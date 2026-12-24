import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  type AutomationsView,
  type CatalogSnapshot,
  DEFAULT_LATE,
  type Firing,
  type RuleView,
  subjectKey,
  type Workspace,
} from "@daive/sdk/contracts"
import { formatters } from "@daive/sdk/i18n"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Schema, Stream } from "effect"
import { ScheduleMessages } from "../src/messages.ts"
import {
  BROKEN,
  FRIDAY_WRAP_UP,
  MERGED_YESTERDAY,
  PROPOSE_CONVERSATION,
  PUSHED,
} from "../src/sandbox/index.ts"
import {
  momentOf,
  type ScheduleEntry,
  SchedulesPlugin,
  workspaceOfEntry,
} from "../src/shared/index.ts"
import { ProposeScheduleInput } from "../src/shared/plugin.ts"
import { lastWeekOf } from "../src/web/model/lastWeek.ts"
import { documentOf, proposalOf } from "../src/web/model/proposal.ts"
import { startLineOf } from "../src/web/model/startLine.ts"
import { type ScheduleState, stateOf } from "../src/web/model/state.ts"

// The real app, its sandbox and its seeds: slower than the default under load.
vi.setConfig({ testTimeout: 120_000 })

/** The team's project as the schedules' tests run it: agents, GitLab, scripts and schedules. */
const FIXTURE = fileURLToPath(new URL("./fixtures/team", import.meta.url))

const OWNER = "schedules"

/** The schedules the seed turns on here. */
const ON_HERE = ["merged-yesterday", "tidy-the-changelog", "weekly-digest"]

/** Every schedule the seed writes, by name. */
const SEEDED = [
  "audit-dependencies",
  "merged-yesterday",
  BROKEN,
  "tidy-the-changelog",
  "weekly-digest",
]

/** The test `body` on the sandbox of the fixture, seeded `ready`, on `home` (a new one when absent). */
const onSandbox = <A, E, R>(body: Effect.Effect<A, E, R>, home?: string) =>
  body.pipe(
    Effect.provide(
      SandboxTestApp({ project: FIXTURE, seed: "ready", ...(home === undefined ? {} : { home }) }),
    ),
    Effect.scoped,
  )

const clients = Effect.gen(function* () {
  return {
    core: yield* coreClient,
    sandbox: yield* sandboxClient,
    schedules: yield* pluginClient(SchedulesPlugin),
  }
})

/** The schedules once `ok` holds of them. */
const schedulesWhen = (ok: (all: ReadonlyArray<ScheduleEntry>) => boolean) =>
  Effect.gen(function* () {
    const { schedules } = yield* clients
    return yield* until(schedules.WatchSchedules(), ok)
  })

/** The seed's schedules, three of them on here: what this machine knows was read. */
const seeded = schedulesWhen(
  (all) =>
    SEEDED.every((name) => all.some((one) => one.name === name)) &&
    ON_HERE.every((name) => all.find((one) => one.name === name)?.here?.on === true),
)

/** The schedules' rules and firings once `ok` holds of them. */
const automationsWhen = (ok: (view: AutomationsView) => boolean) =>
  Effect.gen(function* () {
    const { core } = yield* clients
    return yield* until(core.WatchAutomations(), ok)
  })

const rulesOf = (view: AutomationsView): ReadonlyArray<RuleView> =>
  view.rules.filter((rule) => rule.owner === OWNER)

const ruleIds = (view: AutomationsView) =>
  rulesOf(view)
    .map((rule) => rule.id)
    .toSorted()

const firingsOf = (view: AutomationsView, rule: string): ReadonlyArray<Firing> =>
  view.firings.filter((one) => one.owner === OWNER && one.rule === rule)

/** How long from `now` to the next 08:00 of this machine, and two minutes more. */
const pastNextEight = (now: number): number => {
  const date = new Date(now)
  const eight = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 8, 0, 0, 0)
  if (eight.getTime() <= now) eight.setDate(eight.getDate() + 1)
  return eight.getTime() - now + 2 * 60_000
}

/** Where each schedule stands as the page says it, from what the core and the plugin tell. */
const statesOf = Effect.gen(function* () {
  const { core } = yield* clients
  const all = yield* seeded
  const catalog = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === MERGED_YESTERDAY.action),
  )
  const workspaces = yield* until(core.WatchWorkspaces(), (it: ReadonlyArray<Workspace>) =>
    it.some((one) => one.name === "api"),
  )
  const view = yield* automationsWhen((it) => rulesOf(it).length === ON_HERE.length)
  const now = Date.now()
  return Object.fromEntries(
    all.map((entry): [string, ScheduleState] => [
      entry.name,
      stateOf(entry, {
        rule: rulesOf(view).find((rule) => rule.id === entry.name) ?? null,
        launchable:
          entry.document === null
            ? undefined
            : (catalog.launchables.find(
                (one) => subjectKey(one.subject) === entry.document?.action,
              ) ?? null),
        workspace: workspaceOfEntry(entry, workspaces),
        now,
      }),
    ]),
  )
})

describe("the schedules' sandbox", () => {
  it.live("seeds five schedules: three on here, one of the repository, one broken", () =>
    onSandbox(
      Effect.gen(function* () {
        const all = yield* seeded
        const byName = (name: string) => all.find((one) => one.name === name)
        assert.strictEqual(byName(BROKEN)?.state, "unreadable")
        assert.isNull(byName("audit-dependencies")?.here)
        assert.strictEqual(byName("audit-dependencies")?.state, "kept")
        // Under the sandbox's home, never in a project: not in git.
        assert.isUndefined(byName("merged-yesterday")?.inGit)

        // A rule for each one on here, none for the repository's nor the broken one.
        const view = yield* automationsWhen((it) => rulesOf(it).length === ON_HERE.length)
        assert.deepStrictEqual(ruleIds(view), ON_HERE)
        assert.isTrue(rulesOf(view).every((rule) => rule.enabled))

        // As the page says them: the script and the agent come with the team's seed, not `ready`.
        const states = yield* statesOf
        assert.deepStrictEqual(states, {
          "audit-dependencies": "offHere",
          "merged-yesterday": "asksFirst",
          [BROKEN]: "unreadable",
          "tidy-the-changelog": "actionGone",
          "weekly-digest": "actionGone",
        })
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("shows a teammate's schedule off here, and moves the time a teammate changed", () =>
    onSandbox(
      Effect.gen(function* () {
        const { sandbox } = yield* clients
        const before = yield* seeded
        const merged = before.find((one) => one.name === "merged-yesterday")
        yield* automationsWhen((it) => rulesOf(it).length === ON_HERE.length)

        yield* sandbox.Happen({ cue: `${OWNER}/teammate-pushes` })
        const pushed = yield* schedulesWhen((all) => all.some((one) => one.name === PUSHED))
        assert.isNull(pushed.find((one) => one.name === PUSHED)?.here)
        // Pulled, it makes no rule: nothing of another's runs here before I turn it on.
        const view = yield* automationsWhen((it) => rulesOf(it).length === ON_HERE.length)
        assert.notInclude(ruleIds(view), PUSHED)

        yield* sandbox.Happen({ cue: `${OWNER}/teammate-edits` })
        const nine = momentOf({ ...MERGED_YESTERDAY.when, at: ["09:00"] })
        const edited = yield* schedulesWhen((all) =>
          all.some((one) => one.name === "merged-yesterday" && one.here?.when === nine),
        )
        const after = edited.find((one) => one.name === "merged-yesterday")
        // Its moment changed: it rings from now on, never late for the time it no longer has.
        assert.isAtLeast(after?.here?.from ?? 0, merged?.here?.from ?? Number.POSITIVE_INFINITY)
        const rule = yield* automationsWhen((it) =>
          rulesOf(it).some(
            (one) =>
              one.id === "merged-yesterday" &&
              one.schedule?.when._tag === "Days" &&
              one.schedule.when.at.includes("09:00"),
          ),
        )
        assert.isTrue(rulesOf(rule).find((one) => one.id === "merged-yesterday")?.enabled)
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("keeps the rules, disabled, on a branch without the folder, and as they were back", () =>
    onSandbox(
      Effect.gen(function* () {
        const { sandbox, core } = yield* clients
        yield* seeded
        yield* automationsWhen((it) => rulesOf(it).length === ON_HERE.length)

        yield* sandbox.Happen({ cue: `${OWNER}/branch-without` })
        const gone = yield* schedulesWhen((all) =>
          ON_HERE.every((name) => all.find((one) => one.name === name)?.state === "gone"),
        )
        // Only what this machine knows is left: the repository's and the broken one went with it.
        assert.deepStrictEqual(
          gone.map((one) => one.name),
          ON_HERE,
        )
        const off = yield* automationsWhen(
          (it) => rulesOf(it).length === ON_HERE.length && rulesOf(it).every((one) => !one.enabled),
        )
        assert.deepStrictEqual(ruleIds(off), ON_HERE)

        yield* sandbox.Happen({ cue: `${OWNER}/branch-without`, args: { back: true } })
        yield* schedulesWhen(
          (all) =>
            SEEDED.every((name) => all.some((one) => one.name === name)) &&
            ON_HERE.every((name) => all.find((one) => one.name === name)?.state === "kept"),
        )
        const back = yield* automationsWhen(
          (it) => rulesOf(it).length === ON_HERE.length && rulesOf(it).every((one) => one.enabled),
        )
        assert.deepStrictEqual(ruleIds(back), ON_HERE)
        // Neither gone nor come back started anything.
        assert.deepStrictEqual(
          back.firings.filter((one) => one.owner === OWNER),
          [],
        )
        const runs = yield* until(core.WatchRuns({ rule: { owner: OWNER }, limit: 10 }), () => true)
        assert.deepStrictEqual(runs, [])
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("starts a schedule at its time, and again at its next time after a restart", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-schedules-sandbox-" })
      const first = pastNextEight(Date.now())

      const dueAt = yield* onSandbox(
        Effect.gen(function* () {
          const { sandbox } = yield* clients
          yield* seeded
          yield* automationsWhen((it) => rulesOf(it).length === ON_HERE.length)
          yield* sandbox.Happen({ cue: "clock", args: { by: `${first} millis` } })
          const view = yield* automationsWhen((it) =>
            firingsOf(it, "merged-yesterday").some((one) => one.status === "launched"),
          )
          const [firing] = firingsOf(view, "merged-yesterday")
          // A new session cannot run as a dry run: its run waits for my go-ahead.
          assert.strictEqual(firing?.mode, "ask")
          assert.strictEqual(firing?.status, "launched")
          assert.strictEqual(new Date(firing?.due?.at ?? 0).getHours(), 8)
          return firing?.due?.at ?? 0
        }),
        home,
      )

      // Started again on its home: the rules are there before the clock, and its next 08:00 rings.
      yield* onSandbox(
        Effect.gen(function* () {
          const { sandbox } = yield* clients
          yield* seeded
          yield* automationsWhen((it) => rulesOf(it).length === ON_HERE.length)
          yield* sandbox.Happen({ cue: "clock", args: { by: "24 hours" } })
          const view = yield* automationsWhen((it) =>
            firingsOf(it, "merged-yesterday").some(
              (one) => (one.due?.at ?? 0) > dueAt && one.status === "launched",
            ),
          )
          const next = firingsOf(view, "merged-yesterday").find((one) => (one.due?.at ?? 0) > dueAt)
          assert.strictEqual(next?.status, "launched")
          assert.strictEqual(new Date(next?.due?.at ?? 0).getHours(), 8)
        }),
        home,
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live(
    "replays « every weekday at 8 » on the seed's two weeks: 3 at 08:00, 2 when Daive opened",
    () =>
      onSandbox(
        Effect.gen(function* () {
          const { core } = yield* clients
          const presence = yield* core.ListPresence({ days: 14 })
          const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
          const week = lastWeekOf({
            when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["08:00"] },
            late: DEFAULT_LATE,
            presence,
            now: Date.now(),
            zone,
          })
          assert.strictEqual(week._tag, "Week")
          if (week._tag !== "Week") return
          const { summary } = week
          const said = ScheduleMessages.messages.en["lastWeek.summary"](
            { ...summary, at: summary.onTimeAt ?? "" },
            formatters("en"),
          )
          assert.strictEqual(said, "Ran 5 of 5: 3 at 08:00, 2 when Daive opened")
        }),
      ).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("shows Claude's proposal as a card, and Create is what makes the schedule", () =>
    onSandbox(
      Effect.gen(function* () {
        const { core, schedules } = yield* clients
        yield* seeded
        const catalog = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
          it.launchables.some((one) => one.subject.kind === "session"),
        )
        const workspaces = yield* until(core.WatchWorkspaces(), (it: ReadonlyArray<Workspace>) =>
          it.some((one) => one.name === "api"),
        )
        const session = yield* core.CreateSession({
          workspace: workspaces.find((one) => one.name === "api")?.id ?? "",
        })
        yield* core.SendToSession({
          id: session.id,
          text: `/conversation ${PROPOSE_CONVERSATION.id}`,
        })
        const entries = yield* core.WatchSession({ id: session.id }).pipe(
          Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
          Stream.runCollect,
        )
        const call = [...entries]
          .map((entry) => entry.event)
          .find(
            (event) =>
              event._tag === "ToolUse" && event.tool.endsWith("schedules_propose_schedule"),
          )
        // The card is given this call: what it shows is read from its input.
        assert.strictEqual(call?._tag, "ToolUse")
        const input = Schema.decodeUnknownSync(ProposeScheduleInput)(
          call?._tag === "ToolUse" ? call.input : null,
        )
        assert.strictEqual(input.label, FRIDAY_WRAP_UP.label)

        // Nothing exists before Create.
        assert.isFalse(
          (yield* until(schedules.WatchSchedules(), () => true)).some(
            (one) => one.name === "friday-wrap-up",
          ),
        )
        assert.notInclude(ruleIds(yield* automationsWhen(() => true)), "friday-wrap-up")

        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
        const proposal = proposalOf(input, {
          launchables: catalog.launchables,
          workspaces,
          labelOf: (one) => ("literal" in one.label ? one.label.literal : one.label.key),
          now: Date.now(),
          zone,
        })
        const document = documentOf(proposal)
        assert.isNotNull(document)
        if (document === null) return
        const kind = catalog.actionKinds.find((one) => one.kind === "session") ?? null
        assert.isFalse(startLineOf(document.action, kind, document.when, zone).blocks)

        // Create: the file, this machine, the rule.
        const made = yield* schedules.CreateSchedule({ document })
        assert.strictEqual(made.name, "friday-wrap-up")
        const after = yield* schedulesWhen((all) =>
          all.some((one) => one.name === "friday-wrap-up" && one.here?.on === true),
        )
        assert.strictEqual(after.find((one) => one.name === "friday-wrap-up")?.state, "kept")
        const view = yield* automationsWhen((it) => ruleIds(it).includes("friday-wrap-up"))
        assert.isTrue(rulesOf(view).find((rule) => rule.id === "friday-wrap-up")?.enabled)
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  )
})
