import { assert, describe, it } from "@effect/vitest"
import { Arbitrary, Schema } from "effect"
import { isEnded, RunStatus } from "../runs/Run.ts"
import { admit, isStepIn, rankOf, STUCK_MS } from "./admit.ts"
import { forecast } from "./forecast.ts"
import { placesOf } from "./places.ts"
import type { GateLimits, GateRun, GateState, HoldReason } from "./Queue.ts"

const NOW = 10_000_000
const KINDS = ["agent", "script"]
const OPEN: GateLimits = {
  atOnce: 4,
  aloneAtOnce: 3,
  paused: false,
  alonePaused: false,
  quotaUntil: null,
  quotaYield: null,
}

const hold = (rank: number, more: Partial<NonNullable<GateRun["hold"]>> = {}) => ({
  since: NOW - 1_000,
  rank,
  notBefore: null,
  approval: false,
  tries: 0,
  note: null,
  changes: [],
  ...more,
})

/** A run of a test world: a queued root of `agent` by default. */
const run = (id: string, more: Partial<GateRun> = {}): GateRun => ({
  id,
  parent: null,
  kind: "agent",
  subject: "agent:a",
  status: "queued",
  createdAt: NOW - 100_000,
  startedAt: null,
  updatedAt: NOW - 100_000,
  alone: false,
  claims: { folder: null, target: null, claude: false },
  hold: more.status === undefined || more.status === "queued" ? hold(0) : null,
  ...more,
})

const working = (id: string, more: Partial<GateRun> = {}): GateRun =>
  run(id, { status: "running", startedAt: NOW - 50_000, hold: null, ...more })

const world = (runs: ReadonlyArray<GateRun>, limits: Partial<GateLimits> = {}): GateState => ({
  runs,
  kinds: KINDS,
  limits: { ...OPEN, ...limits },
})

const tags = (reasons: ReadonlyArray<HoldReason> | undefined) => (reasons ?? []).map((r) => r._tag)

// --- the facts of a world, from first principles

const isBusy = (one: GateRun) => one.status === "preparing" || one.status === "running"

const factsOf = (state: GateState) => {
  const byId = new Map(state.runs.map((one) => [one.id, one]))
  const tree = placesOf(
    state.runs.map((one) => ({ id: one.id, parent: one.parent, busy: isBusy(one) })),
  )
  const familyOf = (id: string) => tree.ancestorsOf(id).at(-1)?.id ?? id
  const isStep = isStepIn(byId)
  const placesOfFamily = (family: string) =>
    tree.leaves.filter((leaf) => familyOf(leaf.id) === family).length
  const aloneOf = (one: GateRun) => byId.get(familyOf(one.id))?.alone ?? one.alone
  const aloneLeaves = tree.leaves.filter((leaf) => byId.get(familyOf(leaf.id))?.alone === true)
  const holders = state.runs.filter((one) => one.startedAt !== null || isBusy(one))
  const queued = state.runs.filter((one) => one.status === "queued")
  return { byId, tree, familyOf, isStep, placesOfFamily, aloneOf, aloneLeaves, holders, queued }
}

// --- worlds: forests of 0 to 30 runs of every status, 3 folders, 3 targets, limits from 1 to 5

const Between = (minimum: number, maximum: number) =>
  Schema.Int.check(Schema.isBetween({ minimum, maximum }))

const RawRun = Schema.Struct({
  root: Schema.Boolean,
  pick: Between(0, 29),
  status: RunStatus,
  /** Most runs of a world are queued: the gate is about them. */
  queued: Schema.Boolean,
  /** 3 folders and 3 targets; above, none. */
  folder: Between(0, 5),
  target: Between(0, 6),
  claude: Schema.Boolean,
  alone: Schema.Boolean,
  kind: Schema.Literals(["agent", "agent", "script", "gone"]),
  held: Schema.Boolean,
  approval: Between(0, 5),
  rank: Between(0, 20),
  notBefore: Between(0, 4),
  tries: Between(0, 3),
  created: Between(0, 50),
  updated: Between(0, 150),
  started: Schema.Boolean,
})

const RawLimits = Schema.Struct({
  atOnce: Between(1, 5),
  aloneAtOnce: Between(1, 5),
  paused: Between(0, 3),
  alonePaused: Between(0, 3),
  quota: Between(0, 2),
})

const toWorld = ({
  runs: raws,
  limits,
}: {
  readonly runs: ReadonlyArray<typeof RawRun.Type>
  readonly limits: typeof RawLimits.Type
}): GateState => {
  const runs: Array<GateRun> = []
  raws.forEach((raw, index) => {
    const id = `r${String(index).padStart(2, "0")}`
    const candidate = raw.root || index === 0 ? undefined : runs[raw.pick % index]
    // A run that never started has no step.
    const parent = candidate?.startedAt === null || candidate === undefined ? null : candidate.id
    // An ended root is not in the state.
    const wanted: RunStatus = raw.queued ? "queued" : raw.status
    const status: RunStatus = parent === null && isEnded(wanted) ? "running" : wanted
    const createdAt = NOW - 200_000 + raw.created * 1_000
    const startedAt =
      status === "queued" || status === "preparing"
        ? null
        : status === "cancelled" || status === "interrupted"
          ? raw.started
            ? createdAt + 500
            : null
          : createdAt + 500
    runs.push({
      id,
      parent,
      kind: raw.kind,
      subject: `${raw.kind}:${raw.pick % 3}`,
      status,
      createdAt,
      startedAt,
      updatedAt: Math.max(createdAt, startedAt ?? 0, NOW - raw.updated * 1_000),
      alone: raw.alone,
      claims: {
        folder: raw.folder >= 3 ? null : `f${raw.folder}`,
        target: raw.target >= 3 ? null : `t${raw.target}`,
        claude: raw.claude,
      },
      hold:
        status === "queued" && raw.held
          ? hold(raw.rank, {
              approval: raw.approval === 0,
              notBefore:
                [null, null, NOW - 5_000, NOW + 30_000, NOW + 120_000][raw.notBefore] ?? null,
              tries: raw.tries,
            })
          : null,
    })
  })
  return {
    runs,
    kinds: KINDS,
    limits: {
      atOnce: limits.atOnce,
      aloneAtOnce: limits.aloneAtOnce,
      paused: limits.paused === 0,
      alonePaused: limits.alonePaused === 0,
      quotaUntil: [null, NOW - 1_000, NOW + 600_000][limits.quota] ?? null,
      quotaYield: null,
    },
  }
}

const Worlds = Arbitrary.map(
  Arbitrary.all({
    runs: Arbitrary.array(Arbitrary.schema(RawRun), { maxLength: 30 }),
    limits: Arbitrary.schema(RawLimits),
  }),
  toWorld,
)

/** Small worlds often, worlds of up to 30 runs (the size of a busy day) less often. */
const SIZES = [
  ["small worlds", { arbitrary: { runs: 300 } }],
  ["large worlds", { arbitrary: { runs: 100, size: 30 } }],
] as const

const sortedHeld = (held: ReadonlyMap<string, ReadonlyArray<HoldReason>>) =>
  [...held].sort(([a], [b]) => (a < b ? -1 : 1))

/** The world with `id` moved to the top of the queue. */
const movedUp = (state: GateState, id: string): GateState => {
  const top = Math.min(...state.runs.filter((one) => one.status === "queued").map(rankOf)) - 1
  return {
    ...state,
    runs: state.runs.map((one) =>
      one.id === id ? { ...one, hold: { ...(one.hold ?? hold(0)), rank: top } } : one,
    ),
  }
}

describe.each(SIZES)("admit: properties, %s", (_, MANY) => {
  it.prop(
    "P1: the same input gives the same output, whatever the order of its runs",
    { state: Worlds },
    ({ state }) => {
      const turned = {
        ...state,
        runs: [...state.runs.slice(3), ...state.runs.slice(0, 3)].reverse(),
      }
      const a = admit(state, NOW)
      const b = admit(turned, NOW)
      assert.strictEqual(a.start, b.start)
      assert.deepStrictEqual(a.order, b.order)
      assert.deepStrictEqual(sortedHeld(a.held), sortedHeld(b.held))
    },
    MANY,
  )

  it.prop(
    "P2, P3: with nothing to start, each queued run has a reason; what starts is the first without one",
    { state: Worlds },
    ({ state }) => {
      const { start, order, held } = admit(state, NOW)
      const queued = state.runs.filter((one) => one.status === "queued").map((one) => one.id)
      assert.deepStrictEqual([...order].sort(), [...queued].sort())
      for (const reasons of held.values()) assert.isAbove(reasons.length, 0)
      if (start === null) for (const id of queued) assert.isTrue(held.has(id), id)
      assert.strictEqual(start, order.find((id) => !held.has(id)) ?? null)
    },
    MANY,
  )

  it.prop(
    "P4: a root never starts beyond the places, nor a root started alone beyond its own",
    { state: Worlds },
    ({ state }) => {
      const { held } = admit(state, NOW)
      const facts = factsOf(state)
      for (const one of facts.queued) {
        if (facts.isStep(one) || held.has(one.id)) continue
        assert.isBelow(facts.tree.leaves.length, state.limits.atOnce)
        if (facts.aloneOf(one)) assert.isBelow(facts.aloneLeaves.length, state.limits.aloneAtOnce)
      }
    },
    MANY,
  )

  it.prop(
    "P5: a root never starts on a folder or a target another family holds",
    { state: Worlds },
    ({ state }) => {
      const { held } = admit(state, NOW)
      const facts = factsOf(state)
      for (const one of facts.queued) {
        if (facts.isStep(one) || held.has(one.id)) continue
        for (const other of facts.holders) {
          if (facts.familyOf(other.id) === facts.familyOf(one.id)) continue
          if (one.claims.folder !== null)
            assert.notStrictEqual(other.claims.folder, one.claims.folder)
          if (one.claims.target !== null)
            assert.notStrictEqual(other.claims.target, one.claims.target)
        }
      }
    },
    MANY,
  )

  it.prop(
    "P6: a started family never waits on a place for its first one",
    { state: Worlds },
    ({ state }) => {
      const { held } = admit(state, NOW)
      const facts = factsOf(state)
      for (const one of facts.queued) {
        if (!facts.isStep(one)) continue
        const first = facts.placesOfFamily(facts.familyOf(one.id)) === 0 || facts.tree.lent(one.id)
        if (first) assert.notInclude(tags(held.get(one.id)), "Slot")
      }
    },
    MANY,
  )

  it.prop(
    "P7: moving a root up never makes it wait",
    { state: Worlds },
    ({ state }) => {
      const before = admit(state, NOW)
      const facts = factsOf(state)
      for (const one of facts.queued) {
        if (facts.isStep(one) || before.held.has(one.id)) continue
        const after = admit(movedUp(state, one.id), NOW)
        assert.isFalse(after.held.has(one.id), one.id)
        if (before.start === one.id) assert.strictEqual(after.start, one.id)
      }
    },
    MANY,
  )

  it.prop(
    "P8: a started root that was cut takes no place and keeps its folder and target",
    { state: Worlds },
    ({ state }) => {
      const { held } = admit(state, NOW)
      const facts = factsOf(state)
      for (const cut of state.runs) {
        if (cut.status !== "interrupted" || cut.startedAt === null) continue
        assert.isFalse(facts.tree.leaves.some((leaf) => leaf.id === cut.id))
        for (const one of facts.queued) {
          if (facts.isStep(one) || facts.familyOf(one.id) === facts.familyOf(cut.id)) continue
          const reasons = held.get(one.id) ?? []
          if (one.claims.folder !== null && one.claims.folder === cut.claims.folder) {
            assert.isTrue(
              reasons.some((r) => r._tag === "Folder" && r.folder === cut.claims.folder),
              one.id,
            )
          }
          if (one.claims.target !== null && one.claims.target === cut.claims.target) {
            assert.include(tags(reasons), "Target")
          }
        }
      }
    },
    MANY,
  )

  it.prop(
    "P9: a pause starts no root but lets the steps go; my yes or a missing kind starts nothing",
    { state: Worlds },
    ({ state }) => {
      const { start, held } = admit(state, NOW)
      const facts = factsOf(state)
      if (state.limits.paused) {
        const started = start === null ? undefined : facts.byId.get(start)
        assert.isTrue(started === undefined || facts.isStep(started))
        for (const one of facts.queued) {
          if (facts.isStep(one)) assert.notInclude(tags(held.get(one.id)), "Paused")
        }
      }
      for (const one of facts.queued) {
        if (one.hold?.approval === true || !state.kinds.includes(one.kind)) {
          assert.isTrue(held.has(one.id), one.id)
        }
      }
    },
    MANY,
  )

  it.prop(
    "P11: a tree with a place takes no second one while a root of mine has only Slot",
    { state: Worlds },
    ({ state }) => {
      const { start, held } = admit(state, NOW)
      const facts = factsOf(state)
      const mineWaitsOnPlace = facts.queued.some((one) => {
        const reasons = held.get(one.id) ?? []
        return (
          !facts.isStep(one) &&
          !facts.aloneOf(one) &&
          reasons.length > 0 &&
          reasons.every((r) => r._tag === "Slot")
        )
      })
      const started = start === null ? undefined : facts.byId.get(start)
      if (started === undefined || !facts.isStep(started)) return
      const family = facts.familyOf(started.id)
      const before = facts.placesOfFamily(family)
      if (before === 0) return
      const after = factsOf({
        ...state,
        runs: state.runs.map((one) =>
          one.id === started.id ? { ...one, status: "running", startedAt: NOW } : one,
        ),
      }).placesOfFamily(family)
      if (mineWaitsOnPlace) assert.isAtMost(after, before)
      // A second place goes to a tree only after every root that waits: none of them could start.
      if (after > before) {
        for (const one of facts.queued) {
          if (!facts.isStep(one)) assert.isTrue(held.has(one.id), one.id)
        }
      }
    },
    MANY,
  )
})

// --- the simulation: families whose root launches its steps one by one and waits for each

interface Plan {
  readonly root: GateRun
  readonly steps: ReadonlyArray<{ readonly folder: string | null; readonly ms: number }>
  readonly ms: number
  /** The root waits for its step `waiting` (and lends nothing), else `running`. */
  readonly waits: boolean
}

interface Played {
  readonly starts: ReadonlyMap<string, number>
  readonly left: ReadonlyArray<GateRun>
  /** A run that entered a folder another live family had written, and when. */
  readonly intrusions: ReadonlyArray<{
    readonly run: GateRun
    readonly at: number
    readonly still: boolean
  }>
}

/**
 * Plays a world forward the way the server does: `admit` again after each start, at each end, at
 * each `notBefore` and `quotaUntil`, and every 30 s while something waits (`tick`).
 */
const simulate = (
  state: GateState,
  plans: ReadonlyMap<string, Plan>,
  options: {
    /** When a run that works at the start ends, or `null`: never. */
    readonly endOf: (run: GateRun) => number | null
    /** How long a run started by the play works, or `null`: forever. */
    readonly durationOf: (run: GateRun) => number | null
    readonly tick: boolean
  },
): Played => {
  let runs: Array<GateRun> = [...state.runs]
  const ends = new Map<string, number>()
  const next = new Map<string, number>() // the next step of a family
  const starts = new Map<string, number>()
  const intrusions: Array<{ run: GateRun; at: number; still: boolean }> = []
  const put = (id: string, change: (one: GateRun) => GateRun) => {
    runs = runs.map((one) => (one.id === id ? change(one) : one))
  }
  /** The root's body goes on: its next step, or its own end once it has none left. */
  const goOn = (plan: Plan, at: number) => {
    const { id } = plan.root
    const index = next.get(id) ?? 0
    const step = plan.steps[index]
    if (step === undefined) {
      put(id, (one) => ({ ...one, status: "running", updatedAt: at }))
      ends.set(id, at + plan.ms)
      return
    }
    next.set(id, index + 1)
    runs.push(
      run(`${id}.${index}`, {
        parent: id,
        createdAt: at,
        updatedAt: at,
        alone: plan.root.alone,
        hold: hold(rankOf(plan.root), { since: at }),
        claims: { folder: step.folder, target: null, claude: false },
      }),
    )
    put(id, (one) => ({ ...one, status: plan.waits ? "waiting" : "running", updatedAt: at }))
  }
  for (const one of runs) {
    const end = isBusy(one) ? options.endOf(one) : null
    if (end !== null) ends.set(one.id, end)
  }
  /** What a run that starts at `at` may not do: enter a folder another live family wrote. */
  const intrusionsOf = (started: GateRun, at: number) => {
    const facts = factsOf({ ...state, runs })
    const family = facts.familyOf(started.id)
    const changedAt = (of: string) =>
      Math.max(...runs.filter((one) => facts.familyOf(one.id) === of).map((one) => one.updatedAt))
    for (const other of facts.holders) {
      const theirs = facts.familyOf(other.id)
      if (theirs === family || started.claims.folder === null) continue
      if (other.claims.folder !== started.claims.folder) continue
      const still =
        facts.isStep(started) &&
        at - changedAt(family) >= STUCK_MS &&
        at - changedAt(theirs) >= STUCK_MS
      intrusions.push({ run: started, at, still })
    }
  }
  let t = NOW
  for (let round = 0; round < 2_000; round++) {
    let start = admit({ ...state, runs }, t).start
    while (start !== null) {
      const id = start
      const at = t
      const started = runs.find((one) => one.id === id) as GateRun
      intrusionsOf(started, at)
      starts.set(id, at)
      put(id, (one) => ({ ...one, status: "running", startedAt: at, updatedAt: at, hold: null }))
      const plan = plans.get(id)
      if (plan !== undefined) goOn(plan, at)
      else {
        const ms = options.durationOf(started)
        if (ms !== null) ends.set(id, at + ms)
      }
      start = admit({ ...state, runs }, t).start
    }
    const after = t
    const events = [
      ...ends.values(),
      ...runs.flatMap((one) =>
        one.status === "queued" && one.hold !== null && one.hold.notBefore !== null
          ? [one.hold.notBefore]
          : [],
      ),
      ...(state.limits.quotaUntil === null ? [] : [state.limits.quotaUntil]),
      // The server's gate wakes at least every 30 s.
      ...(options.tick && runs.some((one) => one.status === "queued") ? [t + 30_000] : []),
    ].filter((at) => at > after)
    if (events.length === 0) break
    t = Math.min(...events)
    for (const [id, end] of [...ends]) {
      if (end > t) continue
      ends.delete(id)
      const ended = runs.find((one) => one.id === id)
      if (ended === undefined) continue
      const tree = placesOf(runs.map((one) => ({ id: one.id, parent: one.parent, busy: false })))
      if (tree.ancestorsOf(id).length === 0) {
        // A root ends: its family leaves the state.
        runs = runs.filter(
          (one) => one.id !== id && !tree.ancestorsOf(one.id).some((it) => it.id === id),
        )
        continue
      }
      put(id, (one) => ({ ...one, status: "succeeded", updatedAt: t }))
      const plan = ended.parent === null ? undefined : plans.get(ended.parent)
      if (plan !== undefined) goOn(plan, t)
    }
  }
  return { starts, left: runs, intrusions }
}

const RawStep = Schema.Struct({ folder: Between(0, 3), minutes: Between(1, 10) })

const RawFamily = Schema.Struct({
  folder: Between(0, 3),
  target: Between(0, 3),
  alone: Schema.Boolean,
  waits: Schema.Boolean,
  rank: Between(0, 20),
  minutes: Between(1, 10),
})

/** Families of a root and up to 3 steps, folders crossed at will, targets on the roots alone. */
const Families = Arbitrary.map(
  Arbitrary.all({
    families: Arbitrary.array(
      Arbitrary.all({
        family: Arbitrary.schema(RawFamily),
        steps: Arbitrary.array(Arbitrary.schema(RawStep), { maxLength: 3 }),
      }),
      { minLength: 1, maxLength: 6 },
    ),
    atOnce: Arbitrary.schema(Between(1, 3)),
    aloneAtOnce: Arbitrary.schema(Between(1, 3)),
  }),
  ({ families, atOnce, aloneAtOnce }) => {
    const folder = (n: number) => (n === 3 ? null : `f${n}`)
    const plans = new Map<string, Plan>()
    const durations = new Map<string, number>()
    families.forEach(({ family, steps }, index) => {
      const root = run(`F${index}`, {
        alone: family.alone,
        hold: hold(family.rank),
        claims: {
          folder: folder(family.folder),
          target: family.target === 3 ? null : `t${family.target}`,
          claude: false,
        },
      })
      plans.set(root.id, {
        root,
        steps: steps.map((step) => ({ folder: folder(step.folder), ms: step.minutes * 60_000 })),
        ms: family.minutes * 60_000,
        waits: family.waits,
      })
      steps.forEach((step, n) => {
        durations.set(`${root.id}.${n}`, step.minutes * 60_000)
      })
    })
    const state = world(
      [...plans.values()].map((plan) => plan.root),
      { atOnce, aloneAtOnce },
    )
    return { state, plans, durations }
  },
)

describe("admit: played forward", () => {
  it.prop(
    "P10: with no loop of targets and nothing that waits for me, everything ends",
    { world: Families },
    ({ world: { state, plans, durations } }) => {
      const played = simulate(state, plans, {
        endOf: () => null,
        durationOf: (one) => durations.get(one.id) ?? null,
        tick: true,
      })
      assert.deepStrictEqual(
        played.left.map((one) => `${one.id}:${one.status}`),
        [],
      )
    },
    { arbitrary: { runs: 150 } },
  )

  it.prop(
    "P13: between two steps of a family, no other family enters a folder it wrote",
    { world: Families },
    ({ world: { state, plans, durations } }) => {
      const played = simulate(state, plans, {
        endOf: () => null,
        durationOf: (one) => durations.get(one.id) ?? null,
        tick: true,
      })
      // Only a loop of folders, still for STUCK_MS, lets a step in beside another family.
      for (const intrusion of played.intrusions) assert.isTrue(intrusion.still, intrusion.run.id)
    },
    { arbitrary: { runs: 150 } },
  )

  const TYPICAL: Readonly<Record<string, number>> = {
    "agent:0": 60_000,
    "agent:1": 300_000,
    "script:": 120_000,
  }

  it.prop(
    "P12: on exact durations, the forecast gives the starts of the simulation",
    { state: Worlds },
    ({ state }) => {
      // Roots only: the forecast leaves the queued steps out.
      const roots = { ...state, runs: state.runs.filter((one) => one.parent === null) }
      const typicalOf = (one: GateRun) => TYPICAL[one.subject] ?? TYPICAL[`${one.kind}:`] ?? null
      const played = simulate(roots, new Map(), {
        endOf: (one) => {
          const typical = typicalOf(one)
          return typical === null
            ? null
            : Math.max((one.startedAt ?? NOW) + typical, NOW + typical / 10)
        },
        durationOf: typicalOf,
        tick: false,
      })
      const foreseen = forecast(roots, TYPICAL, NOW)
      for (const one of roots.runs.filter((it) => it.status === "queued")) {
        const expected = foreseen.get(one.id)
        const start = played.starts.get(one.id)
        if (start !== undefined) assert.deepStrictEqual(expected, { _tag: "At", at: start }, one.id)
        else {
          assert.notStrictEqual(expected?._tag, "At", one.id)
          assert.strictEqual(
            expected?._tag,
            one.hold?.approval === true ? "Mine" : "Unknown",
            one.id,
          )
        }
      }
    },
    { arbitrary: { runs: 300 } },
  )
})

describe("admit: named cases", () => {
  it("a parent and its step with one place: the step starts in its parent's", () => {
    const state = world([working("p"), run("c", { parent: "p" })], { atOnce: 1 })
    assert.strictEqual(admit(state, NOW).start, "c")
  })

  it("a root waits for the one place a working tree takes", () => {
    const state = world([working("p"), run("q")], { atOnce: 1 })
    const { start, held } = admit(state, NOW)
    assert.isNull(start)
    assert.deepStrictEqual(held.get("q"), [{ _tag: "Slot", working: 1, atOnce: 1, alone: false }])
  })

  const crossed = (updatedAt: number) =>
    world([
      working("a", { claims: { folder: "fa", target: null, claude: false }, updatedAt }),
      working("b", { claims: { folder: "fb", target: null, claude: false }, updatedAt }),
      run("a1", { parent: "a", claims: { folder: "fb", target: null, claude: false }, updatedAt }),
      run("b1", { parent: "b", claims: { folder: "fa", target: null, claude: false }, updatedAt }),
    ])

  it("crossed folders are lifted after 60 s, not before", () => {
    const before = admit(crossed(NOW - STUCK_MS + 1), NOW)
    assert.isNull(before.start)
    assert.deepStrictEqual(tags(before.held.get("a1")), ["Folder"])
    assert.strictEqual(admit(crossed(NOW - STUCK_MS), NOW).start, "a1")
  })

  it("three families in a ring: one step goes after 60 s", () => {
    const folder = (name: string) => ({ folder: name, target: null, claude: false })
    const ring = (updatedAt: number) =>
      world([
        working("a", { claims: folder("fa"), updatedAt }),
        working("b", { claims: folder("fb"), updatedAt }),
        working("c", { claims: folder("fc"), updatedAt }),
        run("a1", { parent: "a", claims: folder("fb"), updatedAt }),
        run("b1", { parent: "b", claims: folder("fc"), updatedAt }),
        run("c1", { parent: "c", claims: folder("fa"), updatedAt }),
      ])
    assert.isNull(admit(ring(NOW - 1_000), NOW).start)
    assert.strictEqual(admit(ring(NOW - STUCK_MS), NOW).start, "a1")
  })

  it("two scripts that do not wait for each other but move: nothing is lifted", () => {
    const folder = (name: string) => ({ folder: name, target: null, claude: false })
    const old = NOW - 10 * STUCK_MS
    const state = world([
      working("a", { kind: "script", claims: folder("fa"), updatedAt: old }),
      working("b", { kind: "script", claims: folder("fb"), updatedAt: old }),
      // Each script started a step it does not wait for: its family moves.
      working("a0", { parent: "a", updatedAt: old }),
      working("b0", { parent: "b", updatedAt: old }),
      run("a1", { parent: "a", claims: folder("fb"), updatedAt: old }),
      run("b1", { parent: "b", claims: folder("fa"), updatedAt: old }),
    ])
    const { start, held } = admit(state, NOW)
    assert.isNull(start)
    assert.include(tags(held.get("a1")), "Folder")
    assert.include(tags(held.get("b1")), "Folder")
  })

  it("a loop through a target is never lifted", () => {
    const claims = (folder: string, target: string | null) => ({ folder, target, claude: false })
    const old = NOW - 10 * STUCK_MS
    const state = world([
      working("a", { claims: claims("fa", "ta"), updatedAt: old }),
      working("b", { claims: claims("fb", "tb"), updatedAt: old }),
      run("a1", { parent: "a", claims: claims("fb", "tb"), updatedAt: old }),
      run("b1", { parent: "b", claims: claims("fa", "ta"), updatedAt: old }),
    ])
    const { start, held } = admit(state, NOW)
    assert.isNull(start)
    assert.deepStrictEqual(tags(held.get("a1")), ["Target"])
    assert.deepStrictEqual(tags(held.get("b1")), ["Target"])
  })

  it("an orphan step goes as a root, at its root's rank", () => {
    const state = world(
      [
        working("w"),
        run("x", { hold: hold(1) }),
        run("orphan", { parent: "gone", hold: hold(2) }),
        run("y", { hold: hold(3) }),
        run("z", { hold: hold(4) }),
      ],
      { atOnce: 1 },
    )
    const { order, held } = admit(state, NOW)
    assert.deepStrictEqual(order, ["x", "orphan", "y", "z"])
    assert.deepStrictEqual(tags(held.get("orphan")), ["Slot"])
  })

  it("a step whose parent ended goes as a root: a pause holds it", () => {
    const state = world(
      [
        working("root", { status: "waiting" }),
        run("p", { parent: "root", status: "succeeded", startedAt: NOW - 9_000, hold: null }),
        run("orphan", { parent: "p" }),
      ],
      {
        paused: true,
      },
    )
    assert.deepStrictEqual(tags(admit(state, NOW).held.get("orphan")), ["Paused"])
  })

  it("an exclusive action alone in the queue starts at the first admit", () => {
    const state = world([
      run("e", { claims: { folder: "api#fix", target: "agent:review@mr-42", claude: true } }),
    ])
    assert.strictEqual(admit(state, NOW).start, "e")
  })

  it("the same exclusive target held by another family waits for it", () => {
    const claims = { folder: null, target: "agent:review@mr-42", claude: false }
    const state = world([working("w", { claims }), run("e", { claims })])
    assert.deepStrictEqual(admit(state, NOW).held.get("e"), [{ _tag: "Target", run: "w" }])
  })

  it("a family keeps its folder between two steps and after its root was cut", () => {
    const folder = { folder: "api#fix", target: null, claude: false }
    const between = world([
      working("p", { status: "waiting" }),
      run("done", {
        parent: "p",
        status: "succeeded",
        startedAt: NOW - 9_000,
        hold: null,
        claims: folder,
      }),
      run("other", { claims: folder }),
    ])
    assert.deepStrictEqual(admit(between, NOW).held.get("other"), [
      { _tag: "Folder", folder: "api#fix", run: "done" },
    ])
    const cut = world([
      working("p", { status: "interrupted", claims: folder }),
      run("other", { claims: folder }),
    ])
    assert.deepStrictEqual(admit(cut, NOW).held.get("other"), [
      { _tag: "Folder", folder: "api#fix", run: "p" },
    ])
  })

  it("what starts alone keeps its own limit and leaves a place for me", () => {
    const state = world(
      [
        working("w1", { alone: true }),
        working("w2", { alone: true }),
        run("auto", { alone: true }),
        run("mine"),
      ],
      { atOnce: 4, aloneAtOnce: 2 },
    )
    const { start, held } = admit(state, NOW)
    assert.strictEqual(start, "mine")
    assert.deepStrictEqual(held.get("auto"), [{ _tag: "Slot", working: 2, atOnce: 2, alone: true }])
  })

  it("tells every reason, the first first", () => {
    const state = world(
      [
        working("w", { claims: { folder: "f", target: null, claude: false } }),
        run("q", {
          kind: "gone",
          alone: true,
          hold: hold(0, { approval: true, notBefore: NOW + 60_000 }),
          claims: { folder: "f", target: null, claude: true },
        }),
      ],
      { atOnce: 1, paused: false, alonePaused: true, quotaUntil: NOW + 1_000, quotaYield: null },
    )
    assert.deepStrictEqual(tags(admit(state, NOW).held.get("q")), [
      "Approval",
      "KindMissing",
      "Paused",
      "Later",
      "Quota",
      "Folder",
      "Slot",
    ])
  })

  it("makes what starts alone leave the room to my work, and nothing else", () => {
    const yielding = { until: NOW + 600_000, window: "session", utilization: 84 } as const
    const claude = { folder: null, target: null, claude: true }
    const state = world(
      [
        run("rule", { alone: true, claims: claude }),
        run("mine", { alone: false, claims: claude }),
        run("plain", { alone: true }),
        // A step of a tree that started goes on.
        working("tree", { alone: true }),
        run("step", { parent: "tree", alone: true, claims: claude }),
      ],
      { atOnce: 10, aloneAtOnce: 10, quotaYield: yielding },
    )
    const held = admit(state, NOW).held
    assert.deepStrictEqual(held.get("rule"), [
      { _tag: "Quota", resetsAt: NOW + 600_000, yielding: { window: "session", utilization: 84 } },
    ])
    assert.isFalse(held.has("mine"))
    assert.isFalse(held.has("plain"))
    assert.isFalse(held.has("step"))
    // Reset: it goes.
    assert.isFalse(admit(state, NOW + 600_000).held.has("rule"))
    // The limit reached says it first, and holds mine too.
    const reached = admit({ ...state, limits: { ...state.limits, quotaUntil: NOW + 900_000 } }, NOW)
    assert.deepStrictEqual(reached.held.get("rule"), [
      { _tag: "Quota", resetsAt: NOW + 900_000, yielding: null },
    ])
    assert.deepStrictEqual(tags(reached.held.get("mine")), ["Quota"])
  })

  it("holds a run whose plugin is swapped, and lets it go once the swap ended", () => {
    const runs = [run("a"), run("s", { kind: "script" })]
    // Its kind is withdrawn while the swap runs: the swap is said, not the plugin missing.
    const swapping: GateState = {
      ...world(runs),
      kinds: ["script"],
      reloading: { agent: "agents" },
    }
    const during = admit(swapping, NOW)
    assert.deepStrictEqual(during.held.get("a"), [{ _tag: "Reloading", plugin: "agents" }])
    assert.strictEqual(during.start, "s")
    assert.strictEqual(admit(world(runs), NOW).start, "a")
  })

  it("the extra steps of a tree go after the roots that wait", () => {
    const state = world(
      [working("p"), working("c1", { parent: "p" }), run("c2", { parent: "p" }), run("r")],
      { atOnce: 3 },
    )
    const { start, order } = admit(state, NOW)
    assert.deepStrictEqual(order, ["r", "c2"])
    assert.strictEqual(start, "r")
  })

  it("a target that did not answer three times waits for me", () => {
    const state = world([run("q", { hold: hold(0, { tries: 3, notBefore: NOW + 60_000 }) })])
    assert.deepStrictEqual(tags(admit(state, NOW).held.get("q")), ["Unreachable"])
  })
})
