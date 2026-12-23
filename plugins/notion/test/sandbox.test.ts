import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  plan,
  type Session,
  type SessionEntry,
  subjectKey,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { BOARD_FOLLOW, BOARD_ROWS, EVERY_COLUMN, taskId } from "../src/sandbox/world.ts"
import { NotionPlugin, PAGE_KIND } from "../src/shared/index.ts"

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/notion", import.meta.url))

const TASK = { kind: PAGE_KIND, id: taskId(31) }

/** The core's isolated session, no agent of mine. */
const START = "session:isolated"

/** Launches a session on `TASK-31`, as the launch dialog does without a choice: its run. */
const startOnTask = Effect.gen(function* () {
  const core = yield* coreClient
  const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === START),
  )
  const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === START)
  if (launchable === undefined) return yield* Effect.die("A session is not launchable")
  const found = yield* until(
    core.WatchTargets({ refs: [TASK] }),
    (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
  )
  const { request, needs } = plan({
    launchable,
    targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
    kinds: snapshot.targetKinds,
    workspaces: yield* until(core.WatchWorkspaces(), (all) => all.length > 0),
    reads: {},
    choices: { inputs: {}, workspace: null },
  })
  if (request === null) return yield* Effect.die(JSON.stringify(needs))
  return (yield* core.Launch({ request })).run
})

describe("the sandbox of the Notion plugin", () => {
  it.live(
    "follows « Sprint board », and a session started on TASK-31 gets its text",
    () =>
      Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const core = yield* coreClient
        const notion = yield* pluginClient(NotionPlugin)

        // The seed points the plugin at the fake, on the loopback, its token in the vault.
        const info = yield* sandbox.ListSandboxInfo()
        assert.match(info.remotes.notion ?? "", /^http:\/\/127\.0\.0\.1:\d+$/)
        const board = yield* until(
          notion.WatchPages({ follow: BOARD_FOLLOW, filter: "" }),
          (page) => page.total === BOARD_ROWS,
        )
        assert.isTrue(board.items.some((one) => one.page.key === "TASK-31"))

        // Its folder is the one the board's work goes to: nothing is asked.
        const run = yield* startOnTask
        const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
          all.some((one) => one.run === run.id),
        )
        const session = sessions.find((one) => one.run === run.id)
        if (session === undefined) return yield* Effect.die("The run opened no session")

        // What it reads by itself comes back without a card.
        const entries: ReadonlyArray<SessionEntry> = yield* core
          .WatchSession({ id: session.id })
          .pipe(
            Stream.takeUntil(({ event }) => JSON.stringify(event).includes(EVERY_COLUMN)),
            Stream.runCollect,
            Effect.timeout("30 seconds"),
          )
        assert.include(JSON.stringify(entries.at(-1)?.event), EVERY_COLUMN)
        assert.isFalse(entries.some(({ event }) => event._tag === "PermissionAsked"))

        // Notion out of reach: the rows stay, and the plugin says why.
        yield* sandbox.Happen({ cue: "notion/notion-down" })
        const down = yield* until(
          notion.WatchNotion(),
          (state) => state._tag === "Ready" && state.failure !== null,
        )
        assert.strictEqual(
          textKeyOf(down._tag === "Ready" ? down.failure?.message : null),
          "notion.state.offlineNever",
        )
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" }))),
    60_000,
  )
})
