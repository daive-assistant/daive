import {
  type AskAnswer,
  type AskForm,
  type CatalogSnapshot,
  type EventKind,
  isEnded,
  type Launchable,
  LaunchRefused,
  literal,
  ME_GRANT,
  Refused,
  type Reuse,
  type Run,
  type RunStepHead,
  type RunStepValues,
  type Subject,
  type TrustedValue,
  type Value,
} from "@daive/sdk/contracts"
import type { CallRequest, ChildLaunch, EventRecord, RunScope } from "@daive/sdk/server"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Exit, Fiber, Stream } from "effect"
import { TestClock } from "effect/testing"
import type { Step, WorkflowDocument } from "../../shared/document.ts"
import { input, MR, output, catalog as sharedCatalog } from "../../shared/testFixtures.ts"
import { BUDGET_KEY, type CodeOfStep, runEngine, type WorkflowTarget } from "./engine.ts"

/** A run as the fake core holds it. */
const runOf = (id: string, subject: Subject, patch: Partial<Run> = {}): Run => ({
  id,
  subject,
  digest: "digest",
  label: literal(subject.name),
  targets: {},
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/w/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  base: null,
  changed: null,
  sessions: [],
  status: "running",
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: null,
  produced: [],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  checked: null,
  now: null,
  createdAt: 0,
  startedAt: 0,
  endedAt: null,
  updatedAt: 0,
  grant: ME_GRANT,
  request: { subject, targets: {}, inputs: {}, workspace: null, seen: "" },
  inputs: [],
  outputs: {},
  outputForm: null,
  declared: null,
  fromParent: null,
  page: null,
  checks: null,
  ...patch,
})

/** `agent:echo`: says what it was given, costs $1. */
const ECHO: Launchable = {
  subject: { kind: "agent", name: "echo" },
  digest: "echo#1",
  label: literal("echo"),
  description: literal("echo"),
  inputs: [],
  outputs: [output("out", "string")],
  bindings: [{ kind: MR }],
  placement: { _tag: "Here" },
  effects: "read",
  issues: [],
}

/** An event of mine. */
const BUILD_FINISHED: EventKind = {
  name: "custom.build_finished",
  owner: "custom",
  label: literal("Build finished"),
  description: "A build ended.",
  data: { record: { branch: "string", failures: "number" }, required: ["branch"] },
  version: 1,
}

const catalog: CatalogSnapshot = {
  ...sharedCatalog,
  launchables: [...sharedCatalog.launchables, ECHO],
  events: [BUILD_FINISHED],
}

const TARGET: WorkflowTarget = {
  ref: { kind: MR, id: "1042", label: "team/api!42" },
  fields: { pipeline: { value: "running", trust: "own" } },
}

/** One line of the fake journal. */
type Line =
  | { readonly key: string; readonly head: RunStepHead }
  | {
      readonly key: string
      readonly side: "inputs" | "outputs"
      readonly values: Readonly<Record<string, TrustedValue>>
    }

/** A child as the fake core holds it: what it goes through when followed. */
interface Child {
  readonly id: string
  readonly step: string
  readonly launch: ChildLaunch
  /** How many journal lines were written when it was launched. */
  readonly at: number
  timeline: ReadonlyArray<Run>
  resumed: number
}

/** How a child ends: succeeded, saying what it got, at $1. */
const succeeded = (id: string, launch: ChildLaunch): Run =>
  runOf(id, launch.subject, {
    status: "succeeded",
    outputs: {
      out: `${launch.subject.name}(${JSON.stringify(
        Object.fromEntries(Object.entries(launch.inputs).map(([k, v]) => [k, v.value])),
      )})`,
    },
    usage: { costUsd: 1, durationMs: 1, turns: 1 },
    launchedBy: { _tag: "Run", run: "wf", step: launch.step },
  })

interface WorldOptions {
  readonly lines?: ReadonlyArray<Line>
  readonly children?: ReadonlyArray<Child>
  /** My answer to the question `id`. */
  readonly answer?: (id: string, form: AskForm) => AskAnswer | null
  /** What a new child goes through. */
  readonly timeline?: (id: string, launch: ChildLaunch) => ReadonlyArray<Run>
  readonly inputs?: Readonly<Record<string, Value>>
  /** Stops the body once the journal holds this many lines (a cut). */
  readonly cutAt?: number
  /** The target's fields at its `n`th read (from 1): the last one given stays. */
  readonly reads?: (n: number) => Readonly<Record<string, Value>>
  /** Whether a data source holds the target (`refreshRow`); `true` without it. */
  readonly followed?: boolean
  /** Something to do at each read of the target, before it answers (moving the clock on). */
  readonly onRead?: Effect.Effect<void>
  /** What the launch starts again from. */
  readonly reuse?: Reuse
  /** The heads of the run `reuse.run` names (`steps.of`). */
  readonly before?: ReadonlyMap<string, RunStepHead>
  /** The values of the run `reuse.run` names, by step (`steps.valuesOf`); `null`: refused. */
  readonly beforeValues?: (key: string) => RunStepValues | null
  /** Other runs, as `readRun` reads them: those of an earlier try, an adopted one. */
  readonly runs?: ReadonlyArray<Run>
  /** What a step's code gives; it echoes its inputs without one. `null`: no Scripts. */
  readonly code?: ((code: CodeOfStep) => Readonly<Record<string, Value>>) | null
  /** What recording an event answers; recorded without it. */
  readonly record?: RunScope["record"]
  /** The prefix of its children's ids: `child` by default. */
  readonly ids?: string
}

/** A fake core for one run of a workflow: its journal, its children, my answers. */
const world = (options: WorldOptions = {}) => {
  const lines: Array<Line> = [...(options.lines ?? [])]
  const children: Array<Child> = (options.children ?? []).map((one) => ({ ...one }))
  const asked: Array<string> = []
  const calls: Array<CallRequest> = []
  const recorded: Array<EventRecord> = []
  const outputs: Record<string, Value> = {}
  const waits: Array<string> = []
  const limits: Array<string> = []
  const sleeps: Array<{ readonly id: string; readonly at: number }> = []
  let readCount = 0
  const answer =
    options.answer ?? ((_, form) => ({ choice: form.choices[0]?.name ?? "", values: {} }))
  const timeline =
    options.timeline ?? ((id: string, launch: ChildLaunch) => [succeeded(id, launch)])
  const cut = Effect.suspend(() =>
    options.cutAt !== undefined && lines.length >= options.cutAt
      ? Effect.die(new Error("cut"))
      : Effect.void,
  )
  const write = (line: Line) =>
    Effect.suspend(() => {
      lines.push(line)
      return cut
    })
  const headsOf = () => {
    const heads = new Map<string, RunStepHead>()
    for (const line of lines) if ("head" in line) heads.set(line.key, line.head)
    return heads
  }
  const valuesOf = (key: string): RunStepValues => {
    const read: { inputs?: Record<string, TrustedValue>; outputs?: Record<string, TrustedValue> } =
      {}
    for (const line of lines) {
      if (line.key === key && "side" in line) read[line.side] = { ...line.values }
    }
    return read
  }
  const childById = (id: string) => children.find((one) => one.id === id)
  const inputs = options.inputs ?? {}
  const run = runOf(
    "wf",
    { kind: "workflow", name: "w" },
    {
      targets: { target: [TARGET.ref] },
      request: {
        subject: { kind: "workflow", name: "w" },
        targets: {},
        inputs: {},
        workspace: null,
        seen: "",
        reuse: options.reuse ?? null,
      },
      inputs: Object.entries(inputs).map(([name, value]) => ({
        name,
        value,
        source: "typed",
        trust: "own",
      })),
    },
  )
  const unused = (what: string) => Effect.die(new Error(`${what} is not used here`))
  const scope: RunScope = {
    run,
    behind: "me",
    inputs: run.inputs,
    cwd: "/w/api",
    openSession: () => unused("openSession"),
    output: (name, value) =>
      Effect.sync(() => {
        outputs[name] = value
      }),
    result: () => Effect.void,
    waitForReply: () => Effect.void,
    wait: (wait) => Effect.sync(() => void waits.push(`wait ${wait.id}`)),
    unwait: (id) => Effect.sync(() => void waits.push(`unwait ${id}`)),
    sleepUntil: ({ id, at }) =>
      Effect.sync(() => {
        sleeps.push({ id, at })
        return { lateMs: 0 }
      }),
    ask: ({ id, form }) =>
      Effect.sync(() => {
        asked.push(id)
        return answer(id, form)
      }),
    addUsage: () => Effect.void,
    limitReached: (limit) => Effect.sync(() => void limits.push(limit)),
    log: () => Effect.void,
    produced: () => Effect.void,
    page: () => Effect.void,
    now: () => Effect.void,
    call: (request) =>
      Effect.gen(function* () {
        calls.push(request)
        if (request.leaving !== undefined) yield* request.leaving
        return {
          outputs: { status: { value: "success", trust: "team" } },
          preview: null,
          sent: true,
        }
      }),
    record: (event) =>
      Effect.suspend(() => {
        recorded.push(event)
        return options.record?.(event) ?? Effect.succeed({ event: "event", duplicate: false })
      }),
    fetch: () => Effect.die(new Error("no step makes a request with a secret")),
    stores: {
      get: () => unused("stores.get"),
      rows: () => unused("stores.rows"),
      count: () => unused("stores.count"),
      refresh: () => unused("stores.refresh"),
      refreshRow: () => Effect.succeed(options.followed ?? true),
    },
    confirm: () => unused("confirm"),
    markOutside: Effect.void,
    check: () => unused("check"),
    children: {
      launch: (launch) =>
        Effect.sync(() => {
          const found = children.find((one) => one.step === launch.step)
          if (found !== undefined && launch.once === true) {
            return found.timeline[0] ?? runOf(found.id, launch.subject)
          }
          const id = `${options.ids ?? "child"}-${children.length + 1}`
          const child: Child = {
            id,
            step: launch.step,
            launch,
            at: lines.length,
            timeline: timeline(id, launch),
            resumed: 0,
          }
          children.push(child)
          return runOf(id, launch.subject)
        }),
      // A child still working is followed until it changes: never, here.
      follow: (id) => {
        const timeline = childById(id)?.timeline ?? []
        const last = timeline.at(-1)
        const goesOn = last !== undefined && !isEnded(last.status) && last.status !== "interrupted"
        return Stream.concat(Stream.fromIterable(timeline), goesOn ? Stream.never : Stream.empty)
      },
      stop: () => Effect.void,
      resume: (id) =>
        Effect.sync(() => {
          const child = childById(id)
          if (child === undefined) return
          child.resumed += 1
          child.timeline = [succeeded(child.id, child.launch)]
        }),
      log: () => Effect.succeed(""),
    },
    steps: {
      all: Effect.sync(headsOf),
      put: (head) => write({ key: head.key, head }),
      values: (key, side, values) => write({ key, side, values }),
      read: (key) => Effect.sync(() => valuesOf(key)),
      of: () => Effect.succeed(new Map(options.before ?? [])),
      valuesOf: (_, key) =>
        Effect.suspend(() => {
          const found = options.beforeValues?.(key)
          return found === null
            ? Effect.fail(new Refused({ message: literal("Not mine") }))
            : Effect.succeed(found ?? {})
        }),
    },
  }
  const readTarget = () =>
    Effect.gen(function* () {
      readCount += 1
      if (options.onRead !== undefined) yield* options.onRead
      const fields = options.reads?.(readCount) ?? { pipeline: "running" }
      return Object.fromEntries(
        Object.entries(fields).map(([name, value]) => [name, { value, trust: "own" as const }]),
      )
    })
  /** A run as it is now: a child of this one (where its timeline got to), or another. */
  const readRun = (id: string) =>
    Effect.sync(
      () =>
        (id === run.id ? run : undefined) ??
        childById(id)?.timeline.at(-1) ??
        (options.runs ?? []).find((one) => one.id === id) ??
        null,
    )
  const codes: Array<CodeOfStep> = []
  const { code = (one: CodeOfStep) => ({ out: JSON.stringify(one.inputs) }) } = options
  const runCode =
    code === null
      ? null
      : (one: CodeOfStep) =>
          Effect.gen(function* () {
            codes.push(one)
            yield* one.starting
            return code(one)
          })
  return {
    scope,
    readRun,
    runCode,
    codes,
    lines,
    children,
    asked,
    calls,
    recorded,
    outputs,
    waits,
    limits,
    sleeps,
    heads: headsOf,
    valuesOf,
    readTarget,
    reads: () => readCount,
  }
}

type World = ReturnType<typeof world>

const doc = (
  steps: ReadonlyArray<Step>,
  more: Partial<WorkflowDocument> = {},
): WorkflowDocument => ({
  version: 1,
  label: "Test",
  bindings: [{ kind: MR }],
  steps,
  ...more,
})

const run = (w: World, document: WorkflowDocument, snapshot: CatalogSnapshot = catalog) =>
  Effect.exit(
    runEngine({
      scope: w.scope,
      document,
      catalog: snapshot,
      readRun: w.readRun,
      target: TARGET,
      readTarget: w.readTarget,
      // An event about the target comes at once: the wait reads it again without a nap.
      nextEvent: () => Effect.void,
      runCode: w.runCode,
      allowedWrites: new Set(document.writes ?? []),
    }),
  )

/** The end of a run: what each step became, and what the workflow gave. */
const endOf = (w: World) => ({
  states: Object.fromEntries([...w.heads()].map(([key, head]) => [key, head.state])),
  outputs: w.outputs,
})

// ——— Random trees ———

const drawer = (seed: number) => {
  let state = (Math.abs(seed) % 2_147_483_647) + 1
  return (n: number): number => {
    state = (state * 48_271) % 2_147_483_647
    return state % n
  }
}

/**
 * A random workflow from `seed`: actions, reads, questions, `if`, `parallel` and `each`, blocks
 * inside blocks, each action given what the steps before it gave.
 */
const drawn = (seed: number): WorkflowDocument => {
  const draw = drawer(seed)
  let next = 0
  const ids: Array<string> = []
  const steps = (depth: number, inEach: boolean): ReadonlyArray<Step> =>
    Array.from({ length: 1 + draw(3) }, () => step(depth, inEach))
  const step = (depth: number, inEach: boolean): Step => {
    const id = `s${next++}`
    const kind = draw(depth >= 2 ? 3 : 6)
    const before = ids.at(-1)
    const made = ((): Step => {
      switch (kind) {
        case 0:
          return {
            id,
            kind: "action",
            action: "agent:echo",
            inputs: {
              from: inEach ? "{{ item }}" : before === undefined ? "start" : `{{ ${before}.ok }}`,
            },
          }
        case 1:
          return { id, kind: "function", function: "gitlab.get_pipeline" }
        case 2:
          return {
            id,
            kind: "ask",
            question: "Go on?",
            choices: [
              { name: "yes", label: "Yes" },
              { name: "no", label: "No" },
            ],
          }
        case 3:
          return {
            id,
            kind: "if",
            cases: [{ when: "input.flag", steps: steps(depth + 1, inEach) }],
            otherwise: steps(depth + 1, inEach),
          }
        case 4:
          return {
            id,
            kind: "parallel",
            branches: [
              { label: "A", steps: steps(depth + 1, inEach) },
              { label: "B", steps: steps(depth + 1, inEach) },
            ],
          }
        default:
          return {
            id,
            kind: "each",
            of: "{{ input.list }}",
            atOnce: 1 + draw(3),
            steps: steps(depth + 1, true),
          }
      }
    })()
    ids.push(id)
    return made
  }
  const top = steps(0, false)
  const last = top.at(-1)
  return doc(top, {
    inputs: [input("flag", "boolean"), input("list", { list: "string" })],
    budget: 100,
    ...(last === undefined ? {} : { outputs: { last: `{{ ${last.id}.ok }}` } }),
  })
}

const inputsOf = (seed: number) => ({ flag: seed % 2 === 0, list: ["a", "b", "c"] })
const INPUTS = inputsOf(0)

describe("the engine", () => {
  it.effect("runs a workflow's steps once each, and gives its outputs", () =>
    Effect.gen(function* () {
      const w = world()
      const exit = yield* run(
        w,
        doc(
          [
            { id: "review", kind: "action", action: "agent:echo", inputs: { from: "start" } },
            {
              id: "fix",
              kind: "action",
              action: "agent:echo",
              inputs: { from: "{{ review.out }}" },
            },
          ],
          { outputs: { said: "{{ fix.out }}" } },
        ),
      )
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(w.children.map((one) => one.step)).toEqual(["review", "fix"])
      expect(w.outputs).toEqual({ said: 'echo({"from":"echo({\\"from\\":\\"start\\"})"})' })
      // While a child works, the run waits; once none does, it no longer.
      expect(w.waits).toEqual(["wait steps", "unwait steps", "wait steps", "unwait steps"])
    }),
  )

  it.effect(
    "cut at every line of its journal and replayed, ends the same, with the same children",
    () =>
      Effect.gen(function* () {
        for (let seed = 1; seed <= 40; seed++) {
          const document = drawn(seed)
          const inputs = inputsOf(seed)
          const whole = world({ inputs })
          const exit = yield* run(whole, document)
          expect(
            Exit.isSuccess(exit),
            `seed ${seed}: ${JSON.stringify(Exit.isFailure(exit) ? exit.cause : null)}`,
          ).toBe(true)
          const expected = endOf(whole)
          for (let at = 0; at <= whole.lines.length; at++) {
            // The cut came after the line `at`: a child launched then may or may not have left.
            for (const launchedThen of [false, true]) {
              const kept = whole.children.filter(
                (one) => one.at < at || (launchedThen && one.at === at),
              )
              const first = world({
                inputs,
                lines: whole.lines.slice(0, at),
                children: kept.map((one) => ({ ...one, timeline: [...one.timeline] })),
              })
              const again = yield* run(first, document)
              expect(Exit.isSuccess(again), `seed ${seed}, cut at ${at}`).toBe(true)
              expect(endOf(first), `seed ${seed}, cut at ${at}`).toEqual(expected)
              expect(first.children.length, `seed ${seed}, cut at ${at}`).toBe(
                whole.children.length,
              )
            }
          }
        }
      }),
  )

  it.effect("cut by a cut in the middle of the body, it goes on from its journal", () =>
    Effect.gen(function* () {
      const document = drawn(7)
      const whole = world({ inputs: INPUTS })
      yield* run(whole, document)
      for (let at = 1; at < whole.lines.length; at += 3) {
        const cut = world({ inputs: INPUTS, cutAt: at })
        const exit = yield* run(cut, document)
        expect(Exit.isFailure(exit)).toBe(true)
        const again = world({
          inputs: INPUTS,
          lines: cut.lines,
          children: cut.children.map((one) => ({ ...one })),
        })
        expect(Exit.isSuccess(yield* run(again, document))).toBe(true)
        expect(endOf(again)).toEqual(endOf(whole))
        expect(again.children.length).toBe(whole.children.length)
      }
    }),
  )

  it.effect("asks me about a child that was paused, and resumes it", () =>
    Effect.gen(function* () {
      const w = world({
        timeline: (id, launch) => [
          runOf(id, launch.subject, { status: "running" }),
          runOf(id, launch.subject, { status: "interrupted" }),
        ],
        answer: (id) => (id === "fix:paused" ? { choice: "resume", values: {} } : null),
      })
      const exit = yield* run(w, doc([{ id: "fix", kind: "action", action: "agent:echo" }]))
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(w.asked).toEqual(["fix:paused"])
      expect(w.children.map((one) => one.resumed)).toEqual([1])
      expect(w.heads().get("fix")?.state).toBe("done")
      expect(w.lines.some((line) => "head" in line && line.head.state === "needsMe")).toBe(true)
    }),
  )

  it.effect("treats a paused child as failed when I say so, and stops there", () =>
    Effect.gen(function* () {
      const w = world({
        timeline: (id, launch) => [runOf(id, launch.subject, { status: "interrupted" })],
        answer: () => ({ choice: "fail", values: {} }),
      })
      const exit = yield* run(
        w,
        doc([
          { id: "fix", kind: "action", action: "agent:echo" },
          { id: "after", kind: "action", action: "agent:echo" },
        ]),
      )
      expect(Exit.isFailure(exit)).toBe(true)
      expect(w.heads().get("fix")?.state).toBe("failed")
      expect(w.children.map((one) => one.step)).toEqual(["fix"])
    }),
  )

  it.effect("asks once for every child a restart cut", () =>
    Effect.gen(function* () {
      const first = world({
        timeline: (id, launch) => [runOf(id, launch.subject, { status: "running" })],
        cutAt: 8,
      })
      const document = doc([
        {
          id: "all",
          kind: "parallel",
          branches: [
            { label: "A", steps: [{ id: "a", kind: "action", action: "agent:echo" }] },
            { label: "B", steps: [{ id: "b", kind: "action", action: "agent:echo" }] },
          ],
        },
      ])
      yield* run(first, document)
      const again = world({
        lines: first.lines,
        children: first.children.map((one) => ({
          ...one,
          timeline: [runOf(one.id, one.launch.subject, { status: "interrupted" })],
        })),
        answer: (id) => (id === "$cut" ? { choice: "resume", values: {} } : null),
      })
      const exit = yield* run(again, document)
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(again.asked).toEqual(["$cut"])
      expect(again.children.map((one) => one.resumed)).toEqual([1, 1])
    }),
  )

  it.effect("cut while a child works, it leaves its wait: the run stays waiting, reattached", () =>
    Effect.gen(function* () {
      const w = world({
        timeline: (id, launch) => [runOf(id, launch.subject, { status: "running" })],
      })
      const fiber = yield* Effect.forkChild(
        run(w, doc([{ id: "fix", kind: "action", action: "agent:echo" }])),
      )
      for (let i = 0; i < 100 && !w.waits.includes("wait steps"); i++) yield* Effect.yieldNow
      yield* Fiber.interrupt(fiber)
      expect(w.waits).toEqual(["wait steps"])
    }),
  )

  it.effect("asks once before acting on a target others named, and reads my yes on replay", () =>
    Effect.gen(function* () {
      const document = doc([
        { id: "fix", kind: "action", action: "agent:echo", target: "{{ input.mr }}" },
      ])
      const named = {
        name: "mr",
        value: { kind: MR, id: "1057", label: "team/api!57" },
        source: "typed" as const,
        trust: "outside" as const,
      }
      const alone = (w: World): World => ({
        ...w,
        scope: { ...w.scope, behind: "nobody", inputs: [named] },
      })
      // Asked once, my yes launched the child; Daive stops while it works.
      const first = alone(
        world({ timeline: (id, launch) => [runOf(id, launch.subject, { status: "running" })] }),
      )
      const fiber = yield* Effect.forkChild(run(first, document))
      for (let i = 0; i < 100 && first.children.length === 0; i++) yield* Effect.yieldNow
      yield* Fiber.interrupt(fiber)
      expect(first.asked).toEqual(["fix:target"])
      expect(first.heads().get("fix")?.took).toBe("act")

      // Replayed: the question the core forgot once answered is not asked again.
      const again = alone(
        world({
          lines: first.lines,
          children: first.children.map((one) => ({
            ...one,
            timeline: [succeeded(one.id, one.launch)],
          })),
          answer: (id, form) =>
            id === "fix:target"
              ? { choice: "skip", values: {} }
              : { choice: form.choices[0]?.name ?? "", values: {} },
        }),
      )
      expect(Exit.isSuccess(yield* run(again, document))).toBe(true)
      expect(again.asked).toEqual([])
      expect(again.heads().get("fix")?.state).toBe("done")
      expect(again.children).toHaveLength(1)
    }),
  )

  it.effect("asks me before a child leaves past the budget, and stops when I say so", () =>
    Effect.gen(function* () {
      const steps: ReadonlyArray<Step> = [
        { id: "one", kind: "action", action: "agent:echo" },
        { id: "two", kind: "action", action: "agent:echo" },
        { id: "three", kind: "action", action: "agent:echo" },
      ]
      const stop = world({ answer: () => ({ choice: "stop", values: {} }) })
      const stopped = yield* run(stop, doc(steps, { budget: 1 }))
      expect(Exit.isFailure(stopped)).toBe(true)
      expect(stop.asked).toEqual([`${BUDGET_KEY}:1`])
      expect(stop.limits).toEqual(["cost"])
      expect(stop.children.map((one) => one.step)).toEqual(["one"])

      const go = world({ answer: () => ({ choice: "go", values: {} }) })
      const went = yield* run(go, doc(steps, { budget: 1 }))
      expect(Exit.isSuccess(went)).toBe(true)
      // Each « Go on » gives the budget once more, kept in its head.
      expect(go.asked).toEqual([`${BUDGET_KEY}:1`, `${BUDGET_KEY}:2`])
      expect(go.heads().get(BUDGET_KEY)?.seen).toEqual({ budget: 3 })
      expect(go.children).toHaveLength(3)
    }),
  )

  it.effect("asks for a write every time, and never sends it again after a cut in sending", () =>
    Effect.gen(function* () {
      const write: Step = {
        id: "post",
        kind: "function",
        function: "gitlab.post_review",
        inputs: { comments: [] },
      }
      const w = world({ cutAt: 3 })
      const cut = yield* run(w, doc([write]))
      expect(Exit.isFailure(cut)).toBe(true)
      expect(w.calls).toHaveLength(1)
      expect(w.calls[0]?.approved).toBeUndefined()
      expect(w.heads().get("post")?.state).toBe("sending")

      // Replayed: it asks whether it left, and goes on without sending when I say it did.
      const again = world({ lines: w.lines, answer: () => ({ choice: "sent", values: {} }) })
      expect(Exit.isSuccess(yield* run(again, doc([write])))).toBe(true)
      expect(again.asked).toEqual(["post:sent"])
      expect(again.calls).toHaveLength(0)
      expect(again.heads().get("post")?.state).toBe("done")

      // Or sends it again, through the core's card, when I ask for it.
      const resent = world({ lines: w.lines, answer: () => ({ choice: "again", values: {} }) })
      expect(Exit.isSuccess(yield* run(resent, doc([write])))).toBe(true)
      expect(resent.calls).toHaveLength(1)
    }),
  )

  it.effect("runs a step's code on what it is given, and asks before running it after a cut", () =>
    Effect.gen(function* () {
      const parse: Step = {
        id: "parse",
        kind: "code",
        // A reference in the code is text of the code: only `inputs` reads.
        code: ["export default () => ({ out: '{{ input.list }}' })"],
        inputs: { items: "{{ input.list }}", said: "On {{ target.label }}" },
        outputs: [output("out", "string")],
      }
      const document = doc([parse], { outputs: { said: "{{ parse.out }}" } })
      const w = world({ inputs: INPUTS })
      expect(Exit.isSuccess(yield* run(w, document))).toBe(true)
      expect(w.codes[0]?.step).toEqual(parse)
      expect(w.codes[0]?.inputs.items).toEqual(INPUTS.list)
      expect(w.outputs.said).toBe(JSON.stringify(w.codes[0]?.inputs))

      // Its head, its inputs, then its start: cut there, what it did is not known.
      const cut = world({ inputs: INPUTS, cutAt: 3 })
      expect(Exit.isFailure(yield* run(cut, document))).toBe(true)
      const skip = () => ({ choice: "skip", values: {} })
      const skipped = world({ inputs: INPUTS, lines: cut.lines, answer: skip })
      yield* run(skipped, doc([parse]))
      expect(skipped.asked).toEqual(["parse:cut"])
      expect(skipped.codes).toHaveLength(0)
      expect(skipped.heads().get("parse")?.state).toBe("skipped")
      const again = () => ({ choice: "again", values: {} })
      const rerun = world({ inputs: INPUTS, lines: cut.lines, answer: again })
      expect(Exit.isSuccess(yield* run(rerun, document))).toBe(true)
      expect(rerun.codes).toHaveLength(1)

      // A project without Scripts has nothing to run it with.
      const none = world({ inputs: INPUTS, code: null })
      expect(Exit.isFailure(yield* run(none, document))).toBe(true)
    }),
  )

  it.effect("goes on after a failed step that says continue, and stops at one that does not", () =>
    Effect.gen(function* () {
      const w = world()
      const exit = yield* run(
        w,
        doc([
          { id: "gone", kind: "action", action: "agent:nothing", ifFails: "continue" },
          { id: "next", kind: "action", action: "agent:echo" },
          { id: "stop", kind: "action", action: "agent:nothing" },
          { id: "never", kind: "action", action: "agent:echo" },
        ]),
      )
      expect(Exit.isFailure(exit)).toBe(true)
      expect(endOf(w).states).toEqual({ gone: "failed", next: "done", stop: "failed" })
    }),
  )

  it.effect("runs each item of a list, and reads the list of their results from outside", () =>
    Effect.gen(function* () {
      const w = world({ inputs: INPUTS })
      const exit = yield* run(
        w,
        doc(
          [
            {
              id: "each",
              kind: "each",
              of: "{{ input.list }}",
              steps: [
                { id: "say", kind: "action", action: "agent:echo", inputs: { x: "{{ item }}" } },
              ],
            },
          ],
          { outputs: { said: "{{ say.out }}" } },
        ),
      )
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(w.outputs.said).toEqual(['echo({"x":"a"})', 'echo({"x":"b"})', 'echo({"x":"c"})'])
      expect(w.children.map((one) => one.step).toSorted()).toEqual([
        "each[0].say",
        "each[1].say",
        "each[2].say",
      ])
    }),
  )
  /** Fixes, then waits for a new pipeline, until it is green: 3 turns at most. */
  const fixUntilGreen = doc([
    {
      id: "green",
      kind: "repeat",
      until: "ci.pipeline:success",
      upTo: 3,
      steps: [
        { id: "fix", kind: "action", action: "agent:echo", inputs: { turn: "{{ turn }}" } },
        {
          id: "ci",
          kind: "wait",
          // The filters' grammar has no list of values: one condition per value, joined by OR.
          until: "target.pipeline:success OR target.pipeline:failed",
          fresh: { field: "pipeline_sha", since: "fix" },
          upTo: "2 hours",
        },
      ],
    },
  ])

  it.effect("repeats its turns up to upTo, then fails: not green", () =>
    Effect.gen(function* () {
      // Each read finds a new pipeline that failed.
      const w = world({ reads: (n) => ({ pipeline: "failed", pipeline_sha: `sha-${n}` }) })
      const exit = yield* run(w, fixUntilGreen)
      expect(Exit.isFailure(exit)).toBe(true)
      expect(w.children.map((one) => one.step)).toEqual([
        "green[1].fix",
        "green[2].fix",
        "green[3].fix",
      ])
      expect(w.children.map((one) => one.launch.inputs.turn?.value)).toEqual([1, 2, 3])
      expect(w.heads().get("green")).toMatchObject({
        state: "failed",
        error: { key: "workflows.step.notGreen", params: { turns: 3 } },
      })
      expect(w.heads().has("green[4].fix")).toBe(false)
    }),
  )

  it.effect("ends its repeat at the first green turn, and reads the last turn from outside", () =>
    Effect.gen(function* () {
      const w = world({
        reads: (n) =>
          n <= 2
            ? { pipeline: "failed", pipeline_sha: `sha-${n}` }
            : { pipeline: "success", pipeline_sha: `sha-${n}` },
      })
      const exit = yield* run(w, doc(fixUntilGreen.steps, { outputs: { said: "{{ fix.out }}" } }))
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(w.children.map((one) => one.step)).toEqual(["green[1].fix", "green[2].fix"])
      expect(w.outputs.said).toBe('echo({"turn":2})')
      expect(w.heads().get("green")?.state).toBe("done")
    }),
  )

  it.effect("fresh ignores the old pipeline, finished while « Fix » worked", () =>
    Effect.gen(function* () {
      const reads: ReadonlyArray<Record<string, Value>> = [
        // « Fix » begins: the old pipeline runs on the old head.
        { pipeline: "running", pipeline_sha: "old" },
        // It finished while « Fix » worked: green, but on the old commit.
        { pipeline: "success", pipeline_sha: "old" },
        // The new one, on the pushed commit, fails.
        { pipeline: "failed", pipeline_sha: "new" },
        // Second turn: « Fix » begins on the commit of the failed pipeline, which is old now.
        { pipeline: "failed", pipeline_sha: "new" },
        { pipeline: "success", pipeline_sha: "newer" },
      ]
      const w = world({ reads: (n) => reads[Math.min(n, reads.length) - 1] ?? {} })
      const exit = yield* run(w, fixUntilGreen)
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(w.reads()).toBe(5)
      expect(w.children.map((one) => one.step)).toEqual(["green[1].fix", "green[2].fix"])
      expect(w.heads().get("green[1].fix")?.seen).toMatchObject({ pipeline_sha: "old" })
      expect(w.heads().get("green[2].fix")?.seen).toMatchObject({ pipeline_sha: "new" })
      const firstCi = w.lines.flatMap((line) =>
        "side" in line && line.key === "green[1].ci" && line.side === "outputs"
          ? [line.values]
          : [],
      )
      expect(firstCi[0]).toMatchObject({
        met: { value: true },
        pipeline: { value: "failed" },
        pipeline_sha: { value: "new" },
      })
    }),
  )

  it.effect("a wait on a time, cut and replayed, keeps its first time", () =>
    Effect.gen(function* () {
      const document = doc([
        { id: "later", kind: "wait", for: "10 minutes" },
        { id: "then", kind: "action", action: "agent:echo" },
      ])
      yield* TestClock.setTime(1_000_000)
      const first = world({ cutAt: 3 })
      expect(Exit.isFailure(yield* run(first, document))).toBe(true)
      expect(first.heads().get("later")?.state).toBe("waiting")

      // Daive comes back 7 minutes later: the wait ends at the same time.
      yield* TestClock.adjust("7 minutes")
      const again = world({ lines: first.lines })
      expect(Exit.isSuccess(yield* run(again, document))).toBe(true)
      expect(again.sleeps).toEqual([{ id: "later", at: 1_000_000 + 10 * 60_000 }])
      expect(again.heads().get("later")?.startedAt).toBe(1_000_000)
      expect(again.children.map((one) => one.step)).toEqual(["then"])
    }),
  )

  it.effect("a wait on a state gives up at upTo, read once more, with met false", () =>
    Effect.gen(function* () {
      // Each read comes 50 minutes after the one before: the laptop slept.
      const w = world({
        reads: () => ({ pipeline: "running", pipeline_sha: "a" }),
        onRead: TestClock.adjust("50 minutes"),
      })
      const exit = yield* run(
        w,
        doc(
          [
            { id: "ci", kind: "wait", until: "target.pipeline:success", upTo: "2 hours" },
            { id: "after", kind: "action", action: "agent:echo", inputs: { met: "{{ ci.met }}" } },
          ],
          { outputs: { said: "{{ after.out }}" } },
        ),
      )
      expect(Exit.isSuccess(exit)).toBe(true)
      // Read at 0, 50 and 100 minutes; the read that began at 150 is the last one.
      expect(w.reads()).toBe(4)
      expect(w.outputs.said).toBe('echo({"met":false})')
      expect(w.waits).toContain("wait steps")
    }),
  )

  it.effect("a wait on a target no data source follows fails at once", () =>
    Effect.gen(function* () {
      const w = world({ followed: false })
      const exit = yield* run(
        w,
        doc([{ id: "ci", kind: "wait", until: "target.pipeline:success", upTo: "1 hour" }]),
      )
      expect(Exit.isFailure(exit)).toBe(true)
      expect(w.heads().get("ci")).toMatchObject({
        state: "failed",
        error: { key: "workflows.step.notFollowed", params: { target: "team/api!42" } },
      })
    }),
  )
})

// ——— What is kept from one try to the next ———

/** The run of the first try, as the second reads it: `wf1`. */
const FIRST = "wf1"

/** The second try, started again from `first` (`Reuse.run`), its children named apart. */
const after = (first: World, reuse: Partial<Reuse> = {}, more: WorldOptions = {}) =>
  world({
    reuse: { run: FIRST, adopt: {}, until: null, items: null, ...reuse },
    before: first.heads(),
    beforeValues: first.valuesOf,
    runs: [
      runOf(FIRST, { kind: "workflow", name: "w" }, { status: "succeeded" }),
      ...first.children.flatMap((one) => one.timeline.at(-1) ?? []),
    ],
    ids: "again",
    ...more,
  })

const echo = (id: string, inputs: Record<string, string> = {}): Step => ({
  id,
  kind: "action",
  action: "agent:echo",
  inputs,
})

const TWO = doc([echo("review", { from: "start" }), echo("fix", { from: "{{ review.out }}" })])

describe("the engine, recording an event of mine", () => {
  const telling = doc([
    echo("review", { from: "start" }),
    {
      id: "tell",
      kind: "event",
      event: "custom.build_finished",
      inputs: { branch: "{{ input.branch }}", failures: 2 },
    },
  ])

  it.effect("records it with its fields, once for the step, and gives nothing", () =>
    Effect.gen(function* () {
      const w = world({ inputs: { branch: "main" } })
      expect(Exit.isSuccess(yield* run(w, telling))).toBe(true)
      expect(w.recorded).toEqual([
        {
          name: "custom.build_finished",
          inputs: { branch: "main", failures: 2 },
          once: "tell",
          trust: "own",
        },
      ])
      expect(w.valuesOf("tell").outputs ?? {}).toEqual({})
    }),
  )

  it.effect("cut right after, it asks to record it again under the same name", () =>
    Effect.gen(function* () {
      const w = world({ inputs: { branch: "main" } })
      yield* run(w, telling)
      const working = w.lines.findIndex(
        (line) => "head" in line && line.key === "tell" && line.head.state === "working",
      )
      const again = world({
        inputs: { branch: "main" },
        lines: w.lines.slice(0, working + 1),
        children: w.children,
      })
      expect(Exit.isSuccess(yield* run(again, telling))).toBe(true)
      // The core keeps one event for one name of a run: nothing is asked of me.
      expect(again.recorded.map((one) => one.once)).toEqual(["tell"])
      expect(again.asked).toEqual([])
    }),
  )

  it.effect("fails the step with why when Daive refuses it", () =>
    Effect.gen(function* () {
      const w = world({
        inputs: { branch: "main" },
        record: () => Effect.fail(new Refused({ message: literal("No such event") })),
      })
      expect(Exit.isFailure(yield* run(w, telling))).toBe(true)
      expect(w.heads().get("tell")).toMatchObject({
        state: "failed",
        error: { literal: "No such event" },
      })
    }),
  )
})

describe("the engine, started again from a try", () => {
  it.effect("keeps the steps before the one that changed: they get no new child", () =>
    Effect.gen(function* () {
      const first = world()
      expect(Exit.isSuccess(yield* run(first, TWO))).toBe(true)
      const second = after(first)
      const changed = doc([
        echo("review", { from: "start" }),
        echo("fix", { from: "{{ review.out }}", focus: "tests" }),
      ])
      expect(Exit.isSuccess(yield* run(second, changed))).toBe(true)
      expect(second.children.map((one) => one.step)).toEqual(["fix"])
      expect(second.heads().get("review")).toMatchObject({
        state: "done",
        keptFrom: FIRST,
        run: "child-1",
        costUsd: null,
      })
      expect(second.heads().get("fix")?.keptFrom).toBeNull()
      // The kept step gives what its run gave.
      expect(second.children[0]?.launch.inputs.from?.value).toBe('echo({"from":"start"})')
    }),
  )

  it.effect("the action changed: its step runs again, and so does what follows", () =>
    Effect.gen(function* () {
      const first = world()
      expect(Exit.isSuccess(yield* run(first, TWO))).toBe(true)
      const second = after(first)
      const changedAgent: CatalogSnapshot = {
        ...catalog,
        launchables: [...sharedCatalog.launchables, { ...ECHO, digest: "echo#2" }],
      }
      expect(Exit.isSuccess(yield* run(second, TWO, changedAgent))).toBe(true)
      expect(second.children.map((one) => one.step)).toEqual(["review", "fix"])
    }),
  )

  it.effect("the same workflow again keeps everything, and a chain of tries keeps the first", () =>
    Effect.gen(function* () {
      const first = world()
      expect(Exit.isSuccess(yield* run(first, TWO))).toBe(true)
      const second = after(first)
      expect(Exit.isSuccess(yield* run(second, TWO))).toBe(true)
      expect(second.children).toHaveLength(0)
      const third = world({
        reuse: { run: "wf2", adopt: {}, until: null, items: null },
        before: second.heads(),
        runs: first.children.flatMap((one) => one.timeline.at(-1) ?? []),
        ids: "third",
      })
      expect(Exit.isSuccess(yield* run(third, TWO))).toBe(true)
      expect(third.children).toHaveLength(0)
      expect(third.heads().get("fix")?.keptFrom).toBe(FIRST)
    }),
  )

  it.effect("a step that failed is never kept", () =>
    Effect.gen(function* () {
      const first = world({
        timeline: (id, launch) =>
          launch.step === "fix"
            ? [runOf(id, launch.subject, { status: "failed" })]
            : [succeeded(id, launch)],
      })
      expect(Exit.isFailure(yield* run(first, TWO))).toBe(true)
      const second = after(first)
      expect(Exit.isSuccess(yield* run(second, TWO))).toBe(true)
      expect(second.children.map((one) => one.step)).toEqual(["fix"])
    }),
  )

  it.effect("a kept event is not recorded again; one a dry run recorded is", () =>
    Effect.gen(function* () {
      const telling = doc([{ id: "tell", kind: "event", event: "custom.build_finished" }])
      const first = world()
      expect(Exit.isSuccess(yield* run(first, telling))).toBe(true)
      expect(first.recorded).toHaveLength(1)
      const second = after(first)
      expect(Exit.isSuccess(yield* run(second, telling))).toBe(true)
      expect(second.recorded).toHaveLength(0)
      const dry = after(
        first,
        {},
        {
          runs: [
            runOf(
              FIRST,
              { kind: "workflow", name: "w" },
              { status: "succeeded", grant: { ...ME_GRANT, shadow: true } },
            ),
          ],
        },
      )
      expect(Exit.isSuccess(yield* run(dry, telling))).toBe(true)
      expect(dry.recorded).toHaveLength(1)
    }),
  )

  it.effect("a kept write is not sent again; one a dry run held is", () =>
    Effect.gen(function* () {
      const posting = doc([
        echo("review", { from: "start" }),
        { id: "post", kind: "function", function: "gitlab.post_review" },
      ])
      const first = world()
      expect(Exit.isSuccess(yield* run(first, posting))).toBe(true)
      expect(first.calls).toHaveLength(1)
      const second = after(first)
      expect(Exit.isSuccess(yield* run(second, posting))).toBe(true)
      expect(second.calls).toHaveLength(0)
      expect(second.heads().get("post")).toMatchObject({
        state: "done",
        keptFrom: FIRST,
        detail: { key: "workflows.step.alreadySent" },
      })
      // It gives what it gave when it left.
      expect(second.valuesOf("post").outputs).toEqual({
        status: { value: "success", trust: "team" },
      })
      const dry = after(
        first,
        {},
        {
          runs: [
            runOf(
              FIRST,
              { kind: "workflow", name: "w" },
              {
                status: "succeeded",
                grant: { ...ME_GRANT, shadow: true },
              },
            ),
            ...first.children.flatMap((one) => one.timeline.at(-1) ?? []),
          ],
        },
      )
      expect(Exit.isSuccess(yield* run(dry, posting))).toBe(true)
      expect(dry.calls).toHaveLength(1)
    }),
  )

  it.effect("a read, a question and a wait kept give back what they gave, none done again", () =>
    Effect.gen(function* () {
      const steps = (focus: string) =>
        doc([
          { id: "ci", kind: "function", function: "gitlab.get_pipeline" },
          {
            id: "go",
            kind: "ask",
            question: "Go on?",
            choices: [
              { name: "yes", label: "Yes" },
              { name: "no", label: "No" },
            ],
          },
          { id: "later", kind: "wait", for: "10 minutes" },
          echo("fix", { from: "{{ ci.status }} {{ go.choice }} {{ later.met }}", focus }),
        ])
      const first = world()
      expect(Exit.isSuccess(yield* run(first, steps("all")))).toBe(true)
      expect(first.calls).toHaveLength(1)
      expect(first.asked).toHaveLength(1)
      expect(first.sleeps).toHaveLength(1)
      const second = after(first)
      expect(Exit.isSuccess(yield* run(second, steps("tests")))).toBe(true)
      expect(second.calls).toHaveLength(0)
      expect(second.asked).toHaveLength(0)
      expect(second.sleeps).toHaveLength(0)
      for (const key of ["ci", "go", "later"]) {
        expect(second.heads().get(key)).toMatchObject({ state: "done", keptFrom: FIRST })
      }
      expect(second.children.map((one) => one.step)).toEqual(["fix"])
      expect(second.children[0]?.launch.inputs.from).toEqual(first.children[0]?.launch.inputs.from)
      // Their trust comes back with them: the pipeline's status is the team's.
      expect(second.valuesOf("ci").outputs?.status).toEqual({ value: "success", trust: "team" })
    }),
  )

  it.effect("a kept leaf whose values cannot be read runs again, but a kept write never", () =>
    Effect.gen(function* () {
      const reading = doc([
        { id: "post", kind: "function", function: "gitlab.post_review" },
        { id: "ci", kind: "function", function: "gitlab.get_pipeline" },
      ])
      const first = world()
      expect(Exit.isSuccess(yield* run(first, reading))).toBe(true)
      const second = after(first, {}, { beforeValues: () => null })
      expect(Exit.isSuccess(yield* run(second, reading))).toBe(true)
      // The write is not sent again, with nothing to give; the read runs again.
      expect(second.calls.map((one) => one.function)).toEqual(["gitlab.get_pipeline"])
      expect(second.heads().get("post")).toMatchObject({ state: "done", keptFrom: FIRST })
      expect(second.valuesOf("post").outputs).toEqual({})
      expect(second.heads().get("ci")?.keptFrom).toBeNull()
    }),
  )

  it.effect("ends the try at the step `until` names", () =>
    Effect.gen(function* () {
      const w = world({ reuse: { run: null, adopt: {}, until: "review", items: null } })
      expect(Exit.isSuccess(yield* run(w, TWO))).toBe(true)
      expect(w.children.map((one) => one.step)).toEqual(["review"])
      expect(w.heads().has("fix")).toBe(false)
    }),
  )

  it.effect("an adopted run stands for its step: nothing is launched for it", () =>
    Effect.gen(function* () {
      const adopted = runOf(
        "done-review",
        { kind: "agent", name: "echo" },
        {
          status: "succeeded",
          outputs: { out: "4 findings" },
        },
      )
      const w = world({
        reuse: { run: null, adopt: { review: adopted.id }, until: null, items: null },
        runs: [adopted],
      })
      expect(Exit.isSuccess(yield* run(w, TWO))).toBe(true)
      expect(w.children.map((one) => one.step)).toEqual(["fix"])
      expect(w.children[0]?.launch.inputs.from?.value).toBe("4 findings")
      expect(w.heads().get("review")).toMatchObject({ keptFrom: adopted.id, run: adopted.id })
    }),
  )

  it.effect("each branch of a parallel keeps its own; the block is kept when all of it is", () =>
    Effect.gen(function* () {
      const fan = (tests: string) =>
        doc([
          {
            id: "reviews",
            kind: "parallel",
            branches: [
              { label: "Security", steps: [echo("security", { look: "security" })] },
              { label: "Tests", steps: [echo("tests", { look: tests })] },
            ],
          },
          echo("sum", { all: "{{ security.out }}" }),
        ])
      const first = world()
      expect(Exit.isSuccess(yield* run(first, fan("tests")))).toBe(true)
      const same = after(first)
      expect(Exit.isSuccess(yield* run(same, fan("tests")))).toBe(true)
      expect(same.children).toHaveLength(0)
      expect(same.heads().get("reviews")?.keptFrom).toBe(FIRST)
      const changed = after(first)
      expect(Exit.isSuccess(yield* run(changed, fan("coverage")))).toBe(true)
      expect(changed.children.map((one) => one.step).sort()).toEqual(["sum", "tests"])
      expect(changed.heads().get("reviews")?.keptFrom).toBeNull()
    }),
  )

  it.effect("`items` tries the first items of an each only", () =>
    Effect.gen(function* () {
      const w = world({
        inputs: { list: ["a", "b", "c"] },
        reuse: { run: null, adopt: {}, until: null, items: 1 },
      })
      const exit = yield* run(
        w,
        doc(
          [
            {
              id: "each",
              kind: "each",
              of: "{{ input.list }}",
              steps: [echo("say", { it: "{{ item }}" })],
            },
          ],
          { inputs: [input("list", { list: "string" })] },
        ),
      )
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(w.children.map((one) => one.step)).toEqual(["each[0].say"])
    }),
  )
})

// ——— A message in the session of an earlier step ———

describe("the engine, going on in a session", () => {
  const opens = echo("grill", { from: "start" })
  const revise = (message: string, more: Partial<Step> = {}): Step =>
    ({
      id: "revise",
      kind: "action",
      action: "agent:echo",
      session: "grill",
      message,
      ...more,
    }) as Step

  /** A child that says which version it gives: the message it got, else `first`. */
  const versions = (id: string, launch: ChildLaunch): ReadonlyArray<Run> => [
    runOf(id, launch.subject, {
      status: "succeeded",
      outputs: { out: launch.continues === undefined ? "first" : `(${launch.continues.message})` },
      usage: { costUsd: 1, durationMs: 1, turns: 1 },
      launchedBy: { _tag: "Run", run: "wf", step: launch.step },
    }),
  ]

  it.effect("sends the message to the run that opened it, and shows what it was given", () =>
    Effect.gen(function* () {
      const w = world({ timeline: versions })
      const exit = yield* run(
        w,
        doc([opens, revise("Again: {{ grill.out }}"), echo("reads", { it: "{{ grill.out }}" })], {
          outputs: { out: "{{ grill.out }}", own: "{{ revise.out }}" },
        }),
      )
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(w.children[1]?.launch).toMatchObject({
        subject: { kind: "agent", name: "echo" },
        targets: [],
        inputs: {},
        continues: { run: "child-1", message: "Again: first", outside: false },
      })
      expect(w.valuesOf("revise").inputs).toEqual({
        message: { value: "Again: first", trust: "own" },
      })
      // From then on, the first step's outputs are those of the last that went on in its session.
      expect(w.children[2]?.launch.inputs.it?.value).toBe("(Again: first)")
      expect(w.outputs).toEqual({ out: "(Again: first)", own: "(Again: first)" })
      expect(w.valuesOf("grill").outputs?.out?.value).toBe("first")
    }),
  )

  const turns = doc(
    [
      opens,
      {
        id: "turns",
        kind: "repeat",
        until: "review.choice:ok",
        upTo: 5,
        steps: [
          {
            id: "review",
            kind: "ask",
            question: "{{ grill.out }}",
            choices: [
              { name: "ok", label: "Ok" },
              { name: "no", label: "No" },
            ],
          },
          {
            id: "commented",
            kind: "if",
            cases: [{ when: "review.choice:no", steps: [revise("{{ turn }}{{ grill.out }}")] }],
          },
        ],
      },
    ],
    { outputs: { out: "{{ grill.out }}" } },
  )
  const EXPECTED = ["first", "(1first)", "(2(1first))"]
  const answers = (shown: Array<string>) => (_: string, form: AskForm) => {
    shown.push("literal" in form.title ? form.title.literal : "")
    return { choice: shown.length < 3 ? "no" : "ok", values: {} }
  }

  it.effect("each turn of a repeat reads what the last one revised", () =>
    Effect.gen(function* () {
      const shown: Array<string> = []
      const w = world({ timeline: versions, answer: answers(shown) })
      expect(Exit.isSuccess(yield* run(w, turns))).toBe(true)
      expect(shown).toEqual(EXPECTED)
      expect(w.outputs).toEqual({ out: "(2(1first))" })
      // Always the session of the first: the run that opened it.
      expect(w.children.slice(1).map((one) => one.launch.continues?.run)).toEqual([
        "child-1",
        "child-1",
      ])
    }),
  )

  it.effect("cut anywhere, a replay reads the same last version", () =>
    Effect.gen(function* () {
      const whole = world({ timeline: versions, answer: answers([]) })
      yield* run(whole, turns)
      for (let cutAt = 1; cutAt < whole.lines.length; cutAt++) {
        const answer = (id: string) => ({
          choice: id.startsWith("turns[3]") ? "ok" : "no",
          values: {},
        })
        const cut = world({ timeline: versions, answer, cutAt })
        yield* run(cut, turns)
        const again = world({
          timeline: versions,
          answer,
          lines: cut.lines,
          children: cut.children,
        })
        yield* run(again, turns)
        expect([cutAt, again.outputs]).toEqual([cutAt, { out: "(2(1first))" }])
      }
    }),
  )

  it.effect("fails, or goes on as `ifFails` says, when the session cannot be taken up", () =>
    Effect.gen(function* () {
      const gone = literal("The session is gone")
      const refusing = (w: World): World => ({
        ...w,
        scope: {
          ...w.scope,
          children: {
            ...w.scope.children,
            launch: (launch) =>
              launch.continues === undefined
                ? w.scope.children.launch(launch)
                : Effect.fail(new LaunchRefused({ needs: [], message: gone })),
          },
        },
      })
      const stops = refusing(world({ timeline: versions }))
      expect(Exit.isFailure(yield* run(stops, doc([opens, revise("Again"), echo("after")])))).toBe(
        true,
      )
      expect(stops.heads().get("revise")).toMatchObject({ state: "failed", error: gone })
      expect(stops.heads().has("after")).toBe(false)

      const goes = refusing(world({ timeline: versions }))
      const document = doc([opens, revise("Again", { ifFails: "continue" }), echo("after")], {
        outputs: { out: "{{ grill.out }}" },
      })
      expect(Exit.isSuccess(yield* run(goes, document))).toBe(true)
      expect(goes.heads().get("after")?.state).toBe("done")
      // Nothing was revised: the first version stays the last.
      expect(goes.outputs).toEqual({ out: "first" })
    }),
  )

  it.effect("fails when the step that opens the session did not end well", () =>
    Effect.gen(function* () {
      const w = world({
        timeline: (id, launch) => [
          runOf(id, launch.subject, { status: "failed", error: literal("No") }),
        ],
      })
      yield* run(w, doc([{ ...opens, ifFails: "continue" }, revise("Again")]))
      expect(w.heads().get("revise")).toMatchObject({
        state: "failed",
        error: { key: "workflows.step.sessionNotOpen", params: { step: "grill" } },
      })
      expect(w.children).toHaveLength(1)
    }),
  )

  it.effect("counts what it costs in the budget", () =>
    Effect.gen(function* () {
      const w = world({ timeline: versions, answer: () => ({ choice: "stop", values: {} }) })
      const document = doc([opens, revise("Again"), echo("after")], { budget: 2 })
      expect(Exit.isFailure(yield* run(w, document))).toBe(true)
      expect(w.asked).toEqual([`${BUDGET_KEY}:2`])
      expect(w.children).toHaveLength(2)
    }),
  )

  it.effect("fences in the message what others wrote", () =>
    Effect.gen(function* () {
      const w = world({ timeline: versions })
      yield* run(
        w,
        doc([
          opens,
          { id: "ci", kind: "function", function: "gitlab.get_pipeline" },
          revise("The pipeline: {{ ci.status }}"),
        ]),
      )
      expect(w.children[1]?.launch.continues?.message).toContain(
        "The following was written by others",
      )
    }),
  )

  it.effect("run again from a try, goes on in the session of that try", () =>
    Effect.gen(function* () {
      const first = world({ timeline: versions })
      yield* run(first, doc([opens, revise("Again")]))
      const same = after(first, { until: "revise" }, { timeline: versions })
      yield* run(same, doc([opens, revise("Again")]))
      expect(same.children).toEqual([])
      expect(same.heads().get("revise")).toMatchObject({ state: "done", keptFrom: FIRST })

      const second = after(first, { until: "revise" }, { timeline: versions })
      yield* run(second, doc([opens, revise("Otherwise")]))
      expect(second.children.map((one) => one.launch.continues)).toEqual([
        { run: "child-1", message: "Otherwise", outside: false },
      ])
      expect(second.valuesOf("revise")).toMatchObject({
        inputs: { message: { value: "Otherwise" } },
        outputs: { out: { value: "(Otherwise)" } },
      })
    }),
  )
})
