import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxScripted,
  SandboxTestApp,
  sandboxClient,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import {
  type AutomationsView,
  type CatalogSnapshot,
  dataSourceId,
  type RunSummary,
  seenOf,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Schedule } from "effect"
import { MESSAGE_DURING_A_RUN } from "../src/sandbox/conversations.ts"
import { EXPORT_THREAD } from "../src/sandbox/world.ts"
import { LIVE_KEY, SlackPlugin, type WatchesView, type WatchView } from "../src/shared/index.ts"
import { filesOf, temporaryHome } from "./home.ts"

/**
 * A channel I follow, from what is written there to its brief: the sandbox of `examples/slack`, its
 * seed `follow`, the agent « Follow a channel » played by a scripted Claude Code.
 */

const PROJECT = fileURLToPath(new URL("../../../examples/slack", import.meta.url))
const LIVE = dataSourceId("slack", "live", LIVE_KEY)
const INCIDENTS = "C0INCIDENTS"
const THREAD = `${EXPORT_THREAD.channel}:${EXPORT_THREAD.ts}`

const setup = Effect.gen(function* () {
  const core = yield* coreClient
  const sandbox = yield* sandboxClient
  const slack = yield* pluginClient(SlackPlugin)
  yield* until(core.WatchDataSources(), (all) => all.some((one) => one.id === LIVE && one.live))
  yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some(({ subject }) => subject.name === "follow-channel"),
  )
  const happen = (cue: string, args: Record<string, unknown> = {}) => sandbox.Happen({ cue, args })
  /** The channel's automation, once it is as `is` says. */
  const rule = (is: (one: AutomationsView["rules"][number]) => boolean) =>
    Effect.map(
      until(core.WatchAutomations(), (it: AutomationsView) =>
        it.rules.some((one) => one.owner === "slack" && one.id === INCIDENTS && is(one)),
      ),
      ({ rules }) => rules.find((one) => one.id === INCIDENTS),
    )
  const letAlone = Effect.gen(function* () {
    const sight = (yield* rule((one) => one.sight !== null))?.sight
    if (sight == null) return yield* Effect.die(new Error("no sight"))
    yield* core.AllowAlone({ owner: "slack", rule: INCIDENTS, seen: seenOf(sight) })
  })
  /** `count` messages are held for the rule. */
  const gathered = (count: number) => rule((one) => (one.held ?? 0) >= count)
  /** The channel is quiet for long enough: what was gathered is read. */
  const quiet = happen("core/clock", { by: "2 minutes" })
  /** The runs of the channel's rule, the oldest first, once they are as `are` says. */
  const runs = (are: (all: ReadonlyArray<RunSummary>) => boolean) =>
    Effect.map(
      until(core.WatchRuns({ rule: { owner: "slack", id: INCIDENTS }, limit: 50 }), are),
      (all) => all.toSorted((a, b) => a.createdAt - b.createdAt),
    )
  const watch = (is: (one: WatchView) => boolean) =>
    Effect.gen(function* () {
      const all = yield* until(slack.WatchWatches(), (it: WatchesView) =>
        it.watches.some((one) => one.channel === INCIDENTS && is(one)),
      )
      const found = all.watches.find((one) => one.channel === INCIDENTS)
      return found ?? (yield* Effect.die(new Error("not followed")))
    })
  const plays = (conversation: string) =>
    sandbox.PlayConversation({ conversation, action: "agent:follow-channel" })
  const hub = yield* SandboxScripted
  /** The agent of `follows-the-channel-slowly` waits for its cue. */
  const reading = Effect.suspend(() =>
    hub.waitedFor.includes(MESSAGE_DURING_A_RUN) ? Effect.void : Effect.fail("not yet"),
  ).pipe(Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 400 }))
  return { reading, core, slack, happen, rule, letAlone, gathered, quiet, runs, watch, plays }
})

const app = (home: string) =>
  SandboxTestApp({ project: PROJECT, home, seed: "follow", vault: "file" })

/** The sandbox where I follow #incidents, and its home. */
const inSandbox = <A, E>(
  body: (parts: Effect.Success<typeof setup>, home: string) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const home = yield* temporaryHome
    yield* Effect.flatMap(setup, (parts) => body(parts, home)).pipe(
      Effect.scoped,
      Effect.provide(app(home)),
    )
  }).pipe(Effect.scoped)

const isDone = (all: ReadonlyArray<RunSummary>) => all.every((one) => one.status === "succeeded")

describe("a channel I follow", () => {
  it.live(
    "gives one run for a burst, one brief and one reply, once I let it start alone",
    () =>
      inSandbox(({ happen, letAlone, gathered, quiet, runs, watch, rule, slack }, home) =>
        Effect.gen(function* () {
          const asking = yield* rule((one) => one.name === "#incidents")
          assert.deepInclude(asking, { enabled: true, perDay: 40, allowed: null })
          yield* letAlone
          yield* happen("slack/burst")
          yield* gathered(20)
          yield* quiet
          const [run, ...others] = yield* runs((all) => all.length > 0 && isDone(all))
          assert.deepStrictEqual(others, [])
          const { brief, replies, name } = yield* watch((one) => one.brief !== null)
          assert.strictEqual(name, "incidents")
          assert.include(brief?.text, "going down since the rollback")
          assert.deepInclude(brief, {
            before: null,
            run: run?.id ?? "",
            readTo: run?.startedAt ?? 0,
          })
          assert.lengthOf(replies, 1)
          assert.deepInclude(replies[0], { thread: THREAD, state: "proposed", moved: false })

          // Someone goes on there: it says so. I answer from Slack: it leaves.
          const goesOn = { channel: INCIDENTS, thread: EXPORT_THREAD.ts }
          yield* happen("slack/message", { ...goesOn, text: "It did it again, look." })
          yield* watch((one) => one.replies.some(({ moved }) => moved))
          yield* happen("slack/message", { ...goesOn, from: "U0ADA", text: "On it." })
          yield* watch((one) => one.replies.length === 0)

          // The words of Slack are in none of the plugin's files, nor in the run's.
          const files = yield* filesOf(home)
          const kept = files.filter(({ path }) => /^(data|runs|store|events|triggers)\//.test(path))
          assert.isTrue(kept.some(({ path }) => path === `data/slack/watches/${INCIDENTS}.json`))
          for (const words of ["checkout errors", "still start at once", "look.", "On it."]) {
            const found = kept.filter(({ text }) => text.includes(words)).map(({ path }) => path)
            assert.deepStrictEqual(found, [], words)
          }

          // Stopping erases it all, and its automation with it.
          yield* slack.RemoveWatch({ channel: INCIDENTS })
          yield* until(slack.WatchWatches(), (it) => it.watches.length === 0)
          const left = yield* filesOf(home)
          assert.isFalse(left.some(({ path }) => path.startsWith("data/slack/watches/")))
        }),
      ),
    90_000,
  )

  it.live(
    "reads in the next run what was written during one, and nothing moves for one that failed",
    () =>
      inSandbox(({ core, happen, letAlone, gathered, quiet, runs, watch, plays, reading }) =>
        Effect.gen(function* () {
          yield* letAlone
          yield* plays("fails-to-follow")
          yield* happen("slack/message", { channel: INCIDENTS, text: "It starts again." })
          yield* gathered(1)
          yield* quiet
          yield* runs((all) => all[0]?.status === "failed")
          const failed = yield* watch(() => true)
          assert.deepStrictEqual([failed.brief, failed.replies], [null, []])

          yield* plays("follows-the-channel-slowly")
          yield* happen("slack/message", { channel: INCIDENTS, text: "Still there." })
          yield* gathered(1)
          yield* quiet
          // It has read the channel: what comes now, it does not see.
          yield* reading
          yield* happen("slack/message-during-a-run")
          const { brief } = yield* watch((one) => one.brief !== null)
          const second = (yield* runs((all) => all.length === 2)).at(-1)
          assert.deepInclude(brief, {
            before: null,
            run: second?.id ?? "",
            readTo: second?.startedAt ?? 0,
          })

          // It is held for the next one, which reads from before it was written.
          yield* gathered(1)
          yield* quiet
          const third = yield* watch((one) => one.brief !== null && one.brief.run !== second?.id)
          assert.strictEqual(third.brief?.before, brief?.text)
          const { inputs } = yield* until(core.WatchRun({ id: third.brief?.run ?? "" }), () => true)
          const readTo = inputs.find((one) => one.name === "read_to")?.value
          assert.isAtMost(Date.parse(String(readTo)), brief?.readTo ?? 0)
          assert.lengthOf(yield* runs((all) => all.length >= 3), 3)
        }),
      ),
    90_000,
  )

  it.live(
    "goes on after a restart: what was gathered is read once, and its brief is taken once",
    () =>
      Effect.gen(function* () {
        const home = yield* temporaryHome
        yield* Effect.gen(function* () {
          const { letAlone, happen, gathered } = yield* setup
          yield* letAlone
          yield* happen("slack/burst")
          yield* gathered(20)
        }).pipe(Effect.scoped, Effect.provide(app(home)))

        const first = yield* Effect.gen(function* () {
          const { quiet, watch, runs, rule } = yield* setup
          // The files say the same rules: my yes is still there.
          assert.isNotNull((yield* rule(() => true))?.allowed)
          yield* quiet
          const { brief } = yield* watch((one) => one.brief !== null)
          assert.lengthOf(yield* runs(isDone), 1)
          return brief
        }).pipe(Effect.scoped, Effect.provide(app(home)))

        yield* Effect.gen(function* () {
          const { watch, slack } = yield* setup
          const again = yield* watch(() => true)
          assert.deepStrictEqual(again.brief, first)
          assert.lengthOf(again.replies, 1)
          // Dismissed, it stays so, though the run that proposed it is still there.
          yield* slack.DismissReply({ channel: INCIDENTS, reply: again.replies[0]?.id ?? "" })
          const {
            replies,
            name: _,
            paused: _p,
            brief: _b,
            ...settings
          } = yield* watch((one) => one.replies[0]?.state === "dismissed")
          assert.lengthOf(replies, 1)
          // Followed again, it starts from nothing.
          yield* slack.RemoveWatch({ channel: INCIDENTS })
          yield* slack.SaveWatch(settings)
        }).pipe(Effect.scoped, Effect.provide(app(home)))

        yield* Effect.gen(function* () {
          const { runs, watch } = yield* setup
          assert.lengthOf(yield* runs((all) => all.length > 0), 1)
          yield* Effect.sleep("300 millis")
          assert.isNull((yield* watch(() => true)).brief)
        }).pipe(Effect.scoped, Effect.provide(app(home)))
      }).pipe(Effect.scoped),
    90_000,
  )

  it.live(
    "is followed from its page: what cannot be is refused with why, a pause keeps my yes",
    () =>
      inSandbox(({ core, slack, letAlone, rule, watch }, home) =>
        Effect.gen(function* () {
          // The agent of the template, but that it may post replies too.
          const agents = join(home, "authored", "agents")
          yield* Effect.promise(async () => {
            const agent = JSON.parse(await readFile(join(agents, "follow-channel.json"), "utf8"))
            const answers = {
              ...agent,
              name: "answers",
              tools: [...agent.tools, "slack.post_reply"],
            }
            await writeFile(join(agents, "answers.json"), JSON.stringify(answers))
          })
          yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
            it.launchables.some(({ subject }) => subject.name === "answers"),
          )
          const settings = {
            channel: "C0BACKEND",
            agent: "follow-channel",
            workspace: "api",
            quietMs: 60_000,
            atMostMs: 300_000,
            perDay: 10,
          }
          for (const [wrong, key] of [
            [{ channel: "C0RANDOM" }, "slack.watch.notMember"],
            [{ agent: "nobody" }, "slack.watch.noAgent"],
            [{ agent: "fix-the-pipeline" }, "slack.watch.agentUnfit"],
            [{ agent: "answers" }, "slack.watch.agentReplies"],
            [{ quietMs: 600_000 }, "slack.watch.rhythm"],
          ] as const) {
            const refused = yield* Effect.flip(slack.SaveWatch({ ...settings, ...wrong }))
            assert.strictEqual("message" in refused && textKeyOf(refused.message as never), key)
          }
          yield* Effect.flip(slack.SaveWatch({ ...settings, workspace: "nowhere" }))
          yield* Effect.flip(slack.PauseWatch({ channel: "C0BACKEND", paused: true }))

          yield* slack.SaveWatch(settings)
          const two = yield* until(slack.WatchWatches(), (it) => it.watches.length === 2)
          assert.deepStrictEqual(
            two.watches.map((one) => one.name),
            ["backend", "incidents"],
          )

          yield* letAlone
          yield* slack.PauseWatch({ channel: INCIDENTS, paused: true })
          assert.isTrue((yield* watch(() => true)).paused)
          assert.isNotNull((yield* rule((one) => !one.enabled))?.allowed)
          yield* slack.PauseWatch({ channel: INCIDENTS, paused: false })
          assert.strictEqual((yield* rule((one) => one.enabled))?.standing, "alone")
          // Another folder is another thing to say yes to.
          yield* slack.SaveWatch({ ...settings, channel: INCIDENTS, workspace: "billing" })
          assert.strictEqual(
            (yield* rule((one) => one.workspace === "billing"))?.standing,
            "changed",
          )
        }),
      ),
    90_000,
  )

  it.live(
    "is read no more once its agent cannot follow it, until it can again",
    () =>
      inSandbox(({ letAlone, rule }, home) =>
        Effect.gen(function* () {
          yield* letAlone
          const file = join(home, "authored", "agents", "follow-channel.json")
          const before = yield* Effect.promise(() => readFile(file, "utf8"))
          const agent = JSON.parse(before)
          for (const changed of [
            { ...agent, tools: [...agent.tools, "slack.post_reply"] },
            {
              ...agent,
              outputs: agent.outputs.filter((one: { name: string }) => one.name !== "summary"),
            },
          ]) {
            yield* Effect.promise(() => writeFile(file, JSON.stringify(changed)))
            yield* rule((one) => !one.enabled)
            yield* Effect.promise(() => writeFile(file, before))
            assert.strictEqual((yield* rule((one) => one.enabled))?.standing, "alone")
          }
        }),
      ),
    90_000,
  )

  it.live(
    "counts what was written while I paused it, which no brief has",
    () =>
      inSandbox(({ slack, happen, watch, rule }) =>
        Effect.gen(function* () {
          const { unread } = yield* watch(() => true)
          yield* slack.PauseWatch({ channel: INCIDENTS, paused: true })
          yield* happen("slack/message", { channel: INCIDENTS, text: "It starts again." })
          yield* watch((one) => one.unread === unread + 1)
          yield* slack.PauseWatch({ channel: INCIDENTS, paused: false })
          yield* rule((one) => one.enabled && (one.held ?? 0) === 0)
          assert.strictEqual((yield* watch((one) => !one.paused)).unread, unread + 1)
        }),
      ),
    90_000,
  )

  it.live(
    "is followed from nothing: picked among those I am in, let alone, its brief comes by itself",
    () =>
      inSandbox(({ slack, happen, rule, letAlone, gathered, quiet, watch }) =>
        Effect.gen(function* () {
          yield* slack.RemoveWatch({ channel: INCIDENTS })
          yield* until(slack.WatchWatches(), (it) => it.watches.length === 0)
          // What the form offers: the channels I am in, never one I am not.
          const joined = yield* until(slack.WatchJoinedChannels(), (all) => all !== null)
          const names = joined?.map((one) => one.name) ?? []
          assert.include(names, "incidents")
          assert.notInclude(names, "random")

          yield* slack.SaveWatch({
            channel: INCIDENTS,
            agent: "follow-channel",
            workspace: "api",
            quietMs: 60_000,
            atMostMs: 300_000,
            perDay: 40,
          })
          assert.isNull((yield* watch(() => true)).brief)
          assert.strictEqual((yield* rule((one) => one.sight !== null))?.standing, "ask")
          yield* letAlone
          yield* happen("slack/burst")
          yield* gathered(20)
          yield* quiet
          const { brief } = yield* watch((one) => one.brief !== null)
          assert.include(brief?.text, "going down since the rollback")
        }),
      ),
    90_000,
  )
})
