import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp, textKeyOf, until } from "@daive/sandbox/testing"
import {
  CLOCK_DUE_EVENT,
  type RuleView,
  seenOf,
  type TimeOfDay,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Clock, Effect, FileSystem, Stream } from "effect"
import sandbox, {
  FRIDAY_WRAP_UP,
  PROPOSE_AGAIN_CONVERSATION,
  PROPOSE_CONVERSATION,
} from "../src/sandbox/index.ts"
import { SHOWN, WHEN_EXAMPLES } from "../src/server/application/ProposeTool.ts"
import { momentOf } from "../src/server/index.ts"
import {
  DOCUMENT_VERSION,
  MACHINE_FILE_NAME,
  type MachineFile,
  type ScheduleDocument,
  type ScheduleEntry,
  SchedulesPlugin,
  textOf,
} from "../src/shared/index.ts"

const FIXTURE = fileURLToPath(new URL("./fixtures/team", import.meta.url))

const HOUR = 3_600_000

/** The wall time of `at` on this machine, `HH:MM`, as the core's clock reads a schedule. */
const wallTimeOf = (at: number): TimeOfDay => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(at))
  const part = (type: string) => parts.find((one) => one.type === type)?.value ?? "00"
  return `${part("hour")}:${part("minute")}` as TimeOfDay
}

/** Every day at `at`. */
const everyDayAt = (at: TimeOfDay): ScheduleDocument["when"] => ({
  _tag: "Days",
  days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  at: [at],
})

/** A new session in `api` with a message, every day at `at`. */
const sessionAt = (label: string, at: TimeOfDay): ScheduleDocument => ({
  version: DOCUMENT_VERSION,
  label,
  when: everyDayAt(at),
  action: "session:new",
  inputs: { message: "summarize what merged yesterday" },
  workspace: { repo: null, name: "api" },
})

/**
 * The clock of Daive as the app under test reads it: the machine's, `offset.ms` ahead. It sleeps on
 * the live clock: moving it moves what time it is, not how long a wait takes.
 */
const shiftedClock = (live: Clock.Clock, offset: { ms: number }): Clock.Clock => {
  const now = () => live.currentTimeMillisUnsafe() + offset.ms
  return {
    currentTimeMillisUnsafe: now,
    currentTimeMillis: Effect.sync(now),
    currentTimeNanosUnsafe: () => BigInt(now()) * 1_000_000n,
    currentTimeNanos: Effect.sync(() => BigInt(now()) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: live.monotonicTimeNanos,
    sleep: (duration) => live.sleep(duration),
  }
}

/** A home of its own, with the folder `api` of its person, and the clock offset its apps read. */
const homeOf = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-sched-" }))
  const home = `${root}/home`
  yield* fs.makeDirectory(`${home}/user-home/api`, { recursive: true })
  return {
    home,
    folder: `${home}/authored/schedules`,
    machine: `${home}/data/schedules/${MACHINE_FILE_NAME}`,
    offset: { ms: 0 },
  }
})
type Home = Effect.Success<typeof homeOf>

/** `body` on the real app of the fixture project, on `home`, its clock shifted by `home.offset`. */
const onApp = <A, E, R>(home: Home, body: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const live = yield* Clock.Clock
    return yield* body.pipe(
      Effect.provide(
        TestApp({ home: home.home, project: FIXTURE, conversations: sandbox.conversations ?? [] }),
      ),
      Effect.provideService(Clock.Clock, shiftedClock(live, home.offset)),
    )
  })

const clients = Effect.gen(function* () {
  const core = yield* coreClient
  const schedules = yield* pluginClient(SchedulesPlugin)
  return { core, schedules }
})

/** The workspace `api`, added on the first app of a home; the next ones find it there. */
const api = Effect.gen(function* () {
  const { core } = yield* clients
  const all = yield* until(core.WatchWorkspaces(), () => true)
  if (all.some((one) => one.id === "api")) return
  yield* core.AddWorkspace({ path: "~/api" })
  yield* until(core.WatchWorkspaces(), (one: ReadonlyArray<Workspace>) =>
    one.some((workspace) => workspace.id === "api"),
  )
})

/** The schedule `name` once `ok` holds of it. */
const scheduleWhen = (name: string, ok: (entry: ScheduleEntry) => boolean) =>
  Effect.gen(function* () {
    const { schedules } = yield* clients
    const all = yield* until(schedules.WatchSchedules(), (list) =>
      list.some((one) => one.name === name && ok(one)),
    )
    const entry = all.find((one) => one.name === name)
    if (entry === undefined) throw new Error(`no schedule ${name}`)
    return entry
  })

/** The rule of the schedule `name` once `ok` holds of it. */
const ruleWhen = (name: string, ok: (rule: RuleView) => boolean) =>
  Effect.gen(function* () {
    const { core } = yield* clients
    const view = yield* until(core.WatchAutomations(), (one) =>
      one.rules.some((rule) => rule.owner === "schedules" && rule.id === name && ok(rule)),
    )
    const rule = view.rules.find((one) => one.owner === "schedules" && one.id === name)
    if (rule === undefined) throw new Error(`no rule ${name}`)
    return rule
  })

/** The schedules' rules now. */
const rulesNow = Effect.gen(function* () {
  const { core } = yield* clients
  const view = yield* until(core.WatchAutomations(), () => true)
  return view.rules.filter((rule) => rule.owner === "schedules")
})

/** The due times the clock rang for the schedule `name`. */
const duesOf = (name: string) =>
  Effect.gen(function* () {
    const { core } = yield* clients
    const view = yield* until(
      core.WatchEvents({ filter: { names: [CLOCK_DUE_EVENT] } }),
      () => true,
    )
    return view.events.filter((event) => event.data.rule === `schedules/${name}`)
  })

/** Lets me let the rule `name` start alone, as its switch does. */
const allowAlone = (name: string) =>
  Effect.gen(function* () {
    const { core } = yield* clients
    const rule = yield* ruleWhen(name, (one) => one.sight !== null)
    if (rule.sight === null) throw new Error("no sight")
    yield* core.AllowAlone({ owner: "schedules", rule: name, seen: seenOf(rule.sight) })
    return yield* ruleWhen(name, (one) => one.standing === "alone")
  })

describe("the schedules plugin", () => {
  it.live(
    "writes a schedule as its file, turns it on here as a rule, and finds both after a restart",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        const fs = yield* FileSystem.FileSystem
        const created = yield* onApp(
          home,
          Effect.gen(function* () {
            yield* api
            const { schedules } = yield* clients
            const entry = yield* schedules.CreateSchedule({
              document: sessionAt("Merged yesterday", "08:00"),
            })
            assert.strictEqual(entry.name, "merged-yesterday")
            assert.strictEqual(entry.state, "kept")
            assert.strictEqual(entry.here?.on, true)
            // A new session cannot run as a dry run: it asks first.
            const rule = yield* ruleWhen("merged-yesterday", () => true)
            assert.deepStrictEqual(
              [rule.enabled, rule.standing, rule.workspace, rule.editor],
              [true, "ask", "api", "/p/schedules?name=merged-yesterday"],
            )
            assert.deepStrictEqual(rule.subject, { kind: "session", name: "new" })
            // A second one of the same label takes the next name.
            const again = yield* schedules.CreateSchedule({
              document: sessionAt("Merged yesterday", "17:00"),
            })
            assert.strictEqual(again.name, "merged-yesterday-2")
            return rule
          }),
        )
        // In the plugin's authored folder, as it was sent.
        const text = yield* fs.readFileString(`${home.folder}/merged-yesterday.json`)
        assert.strictEqual(text, textOf(sessionAt("Merged yesterday", "08:00")))

        yield* onApp(
          home,
          Effect.gen(function* () {
            const entry = yield* scheduleWhen("merged-yesterday", (one) => one.here !== null)
            assert.strictEqual(entry.here?.on, true)
            const rule = yield* ruleWhen("merged-yesterday", () => true)
            assert.deepStrictEqual(
              [rule.enabled, rule.createdAt, rule.since],
              [true, created.createdAt, created.since],
            )
            assert.strictEqual((yield* rulesNow).length, 2)
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "refuses to save over a file changed since it was read, a one-time run and a new session too often",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        const fs = yield* FileSystem.FileSystem
        yield* onApp(
          home,
          Effect.gen(function* () {
            yield* api
            const { schedules } = yield* clients
            const entry = yield* schedules.CreateSchedule({
              document: sessionAt("Review my queue", "14:00"),
            })
            // Someone changes the file by hand meanwhile.
            yield* fs.writeFileString(
              entry.file,
              textOf({ ...sessionAt("Review my queue", "15:00"), label: "Review the queue" }),
            )
            const refused = yield* Effect.flip(
              schedules.SaveSchedule({
                name: entry.name,
                document: sessionAt("Review my queue", "16:00"),
                base: entry.digest,
              }),
            )
            assert.strictEqual(textKeyOf(refused), "schedules.refused.changed")

            const now = yield* Clock.currentTimeMillis
            const once = yield* Effect.flip(
              schedules.CreateSchedule({
                document: {
                  ...sessionAt("Once", "14:00"),
                  when: { _tag: "Once", at: now + HOUR },
                },
              }),
            )
            assert.strictEqual(textKeyOf(once), "schedules.refused.once")

            const often = yield* Effect.flip(
              schedules.CreateSchedule({
                document: {
                  ...sessionAt("Often", "14:00"),
                  when: { _tag: "Every", minutes: 60 },
                },
              }),
            )
            assert.strictEqual(textKeyOf(often), "schedules.refused.tooOften")
            // Nothing of them was written, nor turned on.
            const names = (yield* until(schedules.WatchSchedules(), () => true)).map(
              (one) => one.name,
            )
            assert.deepStrictEqual(names, ["review-my-queue"])
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "starts a script's schedule as a dry run: its kind can run as one",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        yield* onApp(
          home,
          Effect.gen(function* () {
            yield* api
            const { schedules } = yield* clients
            yield* schedules.CreateSchedule({
              document: {
                ...sessionAt("Weekly digest", "09:00"),
                action: "script:weekly-digest",
                inputs: { since: "7 days" },
              },
            })
            const rule = yield* ruleWhen("weekly-digest", () => true)
            assert.strictEqual(rule.standing, "shadow")
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "moves a time into the past without ringing it late, while Daive runs",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        yield* onApp(
          home,
          Effect.gen(function* () {
            yield* api
            const { schedules } = yield* clients
            // At 08:00, every day at 14:00.
            const t0 = yield* Clock.currentTimeMillis
            const entry = yield* schedules.CreateSchedule({
              document: sessionAt("Review my queue", wallTimeOf(t0 + 6 * HOUR)),
            })
            yield* ruleWhen(entry.name, () => true)
            // At 11:00, 09:00 instead: due two hours ago, after the rule was saved.
            home.offset.ms += 3 * HOUR
            const now = yield* Clock.currentTimeMillis
            const nine = sessionAt("Review my queue", wallTimeOf(t0 + HOUR))
            const saved = yield* schedules.SaveSchedule({
              name: entry.name,
              document: nine,
              base: entry.digest,
            })
            const moved = yield* scheduleWhen(
              entry.name,
              (one) => one.here?.when === momentOf(nine.when),
            )
            assert.isAtLeast(moved.here?.from ?? 0, now)
            const rule = yield* ruleWhen(
              entry.name,
              (one) => momentOf(one.schedule?.when) === momentOf(nine.when),
            )
            assert.isAtLeast(rule.schedule?.notBefore ?? 0, now)
            assert.strictEqual(saved.digest, moved.digest)
            // The clock looks again as the rules change: nothing rang.
            yield* Effect.sleep("1500 millis")
            assert.deepStrictEqual(yield* duesOf(entry.name), [])
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "moves a time into the past without ringing it late, when the file changed while Daive was off",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        const fs = yield* FileSystem.FileSystem
        const t0 = yield* Clock.currentTimeMillis
        const entry = yield* onApp(
          home,
          Effect.gen(function* () {
            yield* api
            const { schedules } = yield* clients
            // At 08:00, every day at 14:00.
            const made = yield* schedules.CreateSchedule({
              document: sessionAt("Review my queue", wallTimeOf(t0 + 6 * HOUR)),
            })
            yield* ruleWhen(made.name, () => true)
            return made
          }),
        )
        // While Daive is off, a pull makes it 09:00; Daive starts again at 11:00.
        const nine = sessionAt("Review my queue", wallTimeOf(t0 + HOUR))
        yield* fs.writeFileString(entry.file, textOf(nine))
        home.offset.ms = 3 * HOUR
        yield* onApp(
          home,
          Effect.gen(function* () {
            const started = yield* Clock.currentTimeMillis
            // The rule says 09:00 from the start: synced before the clock's first look.
            const rule = yield* ruleWhen(entry.name, () => true)
            assert.strictEqual(momentOf(rule.schedule?.when), momentOf(nine.when))
            assert.isAtLeast(rule.schedule?.notBefore ?? 0, t0 + 3 * HOUR)
            assert.isAtMost(rule.schedule?.notBefore ?? 0, started)
            const here = yield* scheduleWhen(entry.name, () => true)
            assert.strictEqual(here.here?.when, momentOf(nine.when))
            yield* Effect.sleep("1500 millis")
            assert.deepStrictEqual(yield* duesOf(entry.name), [])
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "keeps Alone when its file goes and comes back, and when it is turned off and on here",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        const fs = yield* FileSystem.FileSystem
        yield* onApp(
          home,
          Effect.gen(function* () {
            yield* api
            const { schedules } = yield* clients
            const entry = yield* schedules.CreateSchedule({
              document: sessionAt("Nightly tidy", "07:00"),
            })
            yield* allowAlone(entry.name)

            // A branch without the file: its rule is kept, disabled.
            const text = yield* fs.readFileString(entry.file)
            yield* fs.remove(entry.file)
            yield* scheduleWhen(entry.name, (one) => one.state === "gone")
            const gone = yield* ruleWhen(entry.name, (one) => !one.enabled)
            assert.notStrictEqual(gone.allowed, null)
            // Back: it starts alone again.
            yield* fs.writeFileString(entry.file, text)
            yield* scheduleWhen(entry.name, (one) => one.state === "kept")
            yield* ruleWhen(entry.name, (one) => one.enabled && one.standing === "alone")

            // Off here, then on again.
            yield* schedules.SetScheduleHere({ name: entry.name, on: false, from: "now" })
            const off = yield* ruleWhen(entry.name, (one) => !one.enabled)
            assert.strictEqual(off.standing, "alone")
            yield* schedules.SetScheduleHere({ name: entry.name, on: true, from: "now" })
            yield* ruleWhen(entry.name, (one) => one.enabled && one.standing === "alone")

            // Paused until I resume: kept, disabled; a pause to come rings from its end.
            yield* schedules.SetScheduleHere({ name: entry.name, on: true, from: null })
            yield* ruleWhen(entry.name, (one) => !one.enabled && one.standing === "alone")
            const monday = (yield* Clock.currentTimeMillis) + 72 * HOUR
            yield* schedules.SetScheduleHere({ name: entry.name, on: true, from: monday })
            yield* ruleWhen(
              entry.name,
              (one) =>
                one.enabled && one.standing === "alone" && one.schedule?.notBefore === monday,
            )
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "makes no rule of a file that came with a pull, until it is turned on here; deletes file, rule and what it knew",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        const fs = yield* FileSystem.FileSystem
        yield* onApp(
          home,
          Effect.gen(function* () {
            yield* api
            const { schedules } = yield* clients
            yield* fs.makeDirectory(home.folder, { recursive: true })
            yield* fs.writeFileString(
              `${home.folder}/audit.json`,
              textOf(sessionAt("Audit dependencies", "08:00")),
            )
            const pulled = yield* scheduleWhen("audit", () => true)
            assert.deepStrictEqual([pulled.state, pulled.here], ["kept", null])
            yield* Effect.sleep("500 millis")
            assert.deepStrictEqual(
              (yield* rulesNow).map((rule) => rule.id),
              [],
            )

            yield* schedules.SetScheduleHere({ name: "audit", on: true, from: "now" })
            const rule = yield* ruleWhen("audit", (one) => one.enabled)
            assert.strictEqual(rule.standing, "ask")

            const stale = yield* Effect.flip(
              schedules.DeleteSchedule({ name: "audit", base: "stale", forget: false }),
            )
            assert.strictEqual(textKeyOf(stale), "schedules.refused.changed")
            yield* schedules.DeleteSchedule({ name: "audit", base: pulled.digest, forget: false })
            assert.isFalse(yield* fs.exists(`${home.folder}/audit.json`))
            yield* until(schedules.WatchSchedules(), (all) => all.length === 0)
            assert.deepStrictEqual(yield* rulesNow, [])
            const unknown = yield* Effect.flip(
              schedules.SetScheduleHere({ name: "audit", on: true, from: "now" }),
            )
            assert.strictEqual(textKeyOf(unknown), "schedules.refused.unknown")
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "says a file is in git when its folder is in a git working tree, and not otherwise",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const outside = yield* homeOf
        yield* onApp(
          outside,
          Effect.gen(function* () {
            yield* api
            const { schedules } = yield* clients
            yield* schedules.CreateSchedule({ document: sessionAt("Merged yesterday", "08:00") })
            const entry = yield* scheduleWhen("merged-yesterday", () => true)
            assert.isUndefined(entry.inGit)
          }),
        )
        // A `.git` above the folder, as a project's: looked for once, git is never run.
        const inside = yield* homeOf
        yield* fs.makeDirectory(`${inside.home}/.git`, { recursive: true })
        yield* onApp(
          inside,
          Effect.gen(function* () {
            yield* api
            const { schedules } = yield* clients
            yield* schedules.CreateSchedule({ document: sessionAt("Merged yesterday", "08:00") })
            const entry = yield* scheduleWhen("merged-yesterday", () => true)
            assert.isTrue(entry.inGit)
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "takes what this machine knows when another hand writes its file, as a sandbox's seed does",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        const fs = yield* FileSystem.FileSystem
        yield* onApp(
          home,
          Effect.gen(function* () {
            yield* api
            const document = sessionAt("Merged yesterday", "08:00")
            yield* fs.makeDirectory(home.folder, { recursive: true })
            yield* fs.writeFileString(`${home.folder}/merged.json`, textOf(document))
            yield* scheduleWhen("merged", (one) => one.here === null)
            const now = yield* Clock.currentTimeMillis
            const known: MachineFile = {
              version: 1,
              schedules: { merged: { on: true, from: now, when: momentOf(document.when) } },
            }
            yield* fs.writeFileString(home.machine, JSON.stringify(known, null, 2))
            const entry = yield* scheduleWhen("merged", (one) => one.here?.on === true)
            assert.strictEqual(entry.here?.from, now)
            const rule = yield* ruleWhen("merged", (one) => one.enabled)
            assert.strictEqual(rule.standing, "ask")
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "keeps 200 schedules as 200 rules from the start",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        const fs = yield* FileSystem.FileSystem
        yield* onApp(home, api)
        const now = yield* Clock.currentTimeMillis
        const names = Array.from({ length: 200 }, (_, i) => `task-${String(i).padStart(3, "0")}`)
        yield* fs.makeDirectory(home.folder, { recursive: true })
        const machine: MachineFile = { version: 1, schedules: {} }
        const known: Record<string, MachineFile["schedules"][string]> = {}
        for (const [i, name] of names.entries()) {
          const document = sessionAt(`Task ${i}`, wallTimeOf(now + (i + 1) * 60_000))
          yield* fs.writeFileString(`${home.folder}/${name}.json`, textOf(document))
          known[name] = { on: true, from: now, when: momentOf(document.when) }
        }
        yield* fs.writeFileString(
          home.machine,
          JSON.stringify({ ...machine, schedules: known }, null, 2),
        )
        yield* onApp(
          home,
          Effect.gen(function* () {
            const rules = yield* rulesNow
            assert.strictEqual(rules.length, 200)
            assert.isTrue(rules.every((rule) => rule.enabled))
            const { schedules } = yield* clients
            const all = yield* until(schedules.WatchSchedules(), () => true)
            assert.strictEqual(all.length, 200)
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    90_000,
  )

  it.live(
    "starts as a dry run a script's schedule this machine turned on before Daive started",
    () =>
      Effect.gen(function* () {
        const home = yield* homeOf
        const fs = yield* FileSystem.FileSystem
        yield* onApp(home, api)
        const now = yield* Clock.currentTimeMillis
        const document: ScheduleDocument = {
          ...sessionAt("Weekly digest", "09:00"),
          action: "script:weekly-digest",
          inputs: { since: "7 days" },
        }
        yield* fs.makeDirectory(home.folder, { recursive: true })
        yield* fs.writeFileString(`${home.folder}/weekly-digest.json`, textOf(document))
        const known: MachineFile = {
          version: 1,
          schedules: { "weekly-digest": { on: true, from: now, when: momentOf(document.when) } },
        }
        yield* fs.writeFileString(home.machine, JSON.stringify(known, null, 2))
        yield* onApp(
          home,
          Effect.gen(function* () {
            const [rule] = yield* rulesNow
            assert.strictEqual(rule?.id, "weekly-digest")
            assert.strictEqual(rule?.standing, "shadow")
          }),
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  describe("Claude proposes a schedule", () => {
    const TOOL = "mcp__daive__schedules_propose_schedule"

    /** The calls of the tool and what each answered, in a session of `api` that plays `conversation`. */
    const proposals = (conversation: string) =>
      Effect.gen(function* () {
        const { core } = yield* clients
        yield* api
        const session = yield* core.CreateSession({ workspace: "api" })
        yield* core.SendToSession({ id: session.id, text: `/conversation ${conversation}` })
        const entries = yield* core.WatchSession({ id: session.id }).pipe(
          Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
          Stream.runCollect,
          Effect.timeout("20 seconds"),
        )
        const events = [...entries].map((entry) => entry.event)
        return events.flatMap((event) => {
          if (event._tag !== "ToolUse" || event.tool !== TOOL) return []
          const result = events.find((one) => one._tag === "ToolResult" && one.id === event.id)
          return [{ input: event.input, result: result?._tag === "ToolResult" ? result : null }]
        })
      })

    it.live(
      "answers that it was shown, and nothing exists before Create",
      () =>
        Effect.gen(function* () {
          const home = yield* homeOf
          yield* onApp(
            home,
            Effect.gen(function* () {
              const { core, schedules } = yield* clients
              const [call, ...more] = yield* proposals(PROPOSE_CONVERSATION.id)
              assert.lengthOf(more, 0)
              assert.deepStrictEqual(call?.input, FRIDAY_WRAP_UP)
              assert.isFalse(call?.result?.isError)
              assert.include(call?.result?.text ?? "", SHOWN)
              // No file, no machine entry, no rule.
              assert.deepStrictEqual(yield* until(schedules.WatchSchedules(), () => true), [])
              const view = yield* until(core.WatchAutomations(), () => true)
              assert.deepStrictEqual(
                view.rules.filter((rule) => rule.owner === "schedules"),
                [],
              )
              const fs = yield* FileSystem.FileSystem
              assert.isFalse(yield* fs.exists(home.folder))
              assert.isFalse(yield* fs.exists(home.machine))
            }),
          )
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      60_000,
    )

    it.live(
      "gets the examples of a moment it did not say, then goes on",
      () =>
        Effect.gen(function* () {
          const home = yield* homeOf
          yield* onApp(
            home,
            Effect.gen(function* () {
              const [unclear, again] = yield* proposals(PROPOSE_AGAIN_CONVERSATION.id)
              assert.include(unclear?.result?.text ?? "", WHEN_EXAMPLES)
              assert.notInclude(unclear?.result?.text ?? "", SHOWN)
              assert.include(again?.result?.text ?? "", SHOWN)
            }),
          )
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      60_000,
    )
  })
})
