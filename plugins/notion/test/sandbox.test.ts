import { fileURLToPath } from "node:url"
import {
  coreClient,
  HeldSessions,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import {
  Allow,
  type CatalogSnapshot,
  ME_GRANT,
  plan,
  type Session,
  type SessionEntry,
  subjectKey,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import {
  ANA,
  BOARD_FOLLOW,
  BOARD_ROWS,
  EVERY_COLUMN,
  NOTES_FOLLOW,
  taskId,
} from "../src/sandbox/world.ts"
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

/** A session of mine in the folder of the board, playing `/conversation <name>`. */
const talk = (name: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const [workspace] = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
    if (workspace === undefined) return yield* Effect.die("The seed adds no folder")
    yield* until(core.WatchTargets({ refs: [TASK] }), (all: ReadonlyArray<TargetLookup>) =>
      all.every((one) => one._tag === "Found"),
    )
    const { id } = yield* (yield* HeldSessions).create({
      grant: ME_GRANT,
      cwd: workspace.path,
      permissionMode: "auto",
      tools: ["notion_add_to_page", "notion_create_page"],
    })
    yield* core.SendToSession({ id, text: `/conversation ${name}` })
    return id
  })

/** Says yes to the next card of the session `id`: what the card showed. */
const accept = (id: string, seen: ReadonlyArray<string> = []) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const nextOf = (all: ReadonlyArray<Session>) =>
      all.find((one) => one.id === id)?.pending.find((one) => !seen.includes(one.id))
    const request = nextOf(yield* until(core.WatchSessions(), (all) => nextOf(all) !== undefined))
    if (request === undefined) return yield* Effect.die("The session asks nothing.")
    yield* core.AnswerPermission({
      id,
      requestId: request.id,
      decision: new Allow({ always: false }),
    })
    return request
  })

/** What the session `id` said, up to `words`. */
const saidUpTo = (id: string, words: string) =>
  Effect.gen(function* () {
    const entries: ReadonlyArray<SessionEntry> = yield* (yield* coreClient)
      .WatchSession({ id })
      .pipe(
        Stream.takeUntil(({ event }) => JSON.stringify(event).includes(words)),
        Stream.runCollect,
        Effect.timeout("30 seconds"),
      )
    return JSON.stringify(entries)
  })

/** The writes the fake Notion kept. */
const written = Effect.gen(function* () {
  const all = yield* (yield* sandboxClient).ListFakeWrites({ plugin: NotionPlugin.id })
  return all.map(({ kind, body }) => ({ kind, body: JSON.stringify(body) }))
})

const ready = SandboxTestApp({ project: PROJECT, seed: "ready" })

describe("the conversations of the sandbox", () => {
  it.live(
    "writes-decisions: one card, then one write",
    () =>
      Effect.gen(function* () {
        const id = yield* talk("writes-decisions")
        const { preview } = yield* accept(id)
        assert.include(preview?.text ?? "", "UTF-8 with a byte order mark")
        yield* saidUpTo(id, "Done with the decisions.")
        const all = yield* written
        assert.deepStrictEqual(
          all.map(({ kind }) => kind),
          ["page.text"],
        )
        assert.include(all[0]?.body, "Visible columns only")
      }).pipe(Effect.provide(ready), Effect.scoped),
    60_000,
  )

  it.live(
    "writes-a-mention: nobody is told, her name leaves as text",
    () =>
      Effect.gen(function* () {
        const id = yield* talk("writes-a-mention")
        const { preview } = yield* accept(id)
        assert.include(JSON.stringify(preview?.facts), "notion.write.madePlain")
        yield* saidUpTo(id, "Done with the page.")
        const [one, ...others] = yield* written
        assert.deepStrictEqual(others, [])
        assert.include(one?.body, `${ANA.name} asked for`)
        assert.notInclude(one?.body, "user://")
      }).pipe(Effect.provide(ready), Effect.scoped),
    60_000,
  )

  it.live(
    "reads-elsewhere: a card for each of the two reads, nothing written",
    () =>
      Effect.gen(function* () {
        const id = yield* talk("reads-elsewhere")
        const first = yield* accept(id)
        const second = yield* accept(id, [first.id])
        assert.deepStrictEqual(
          [first, second].map(({ preview }) => preview?.operation),
          [NotionPlugin.tools.read_page.fullName, NotionPlugin.tools.search_pages.fullName],
        )
        assert.include(yield* saidUpTo(id, "That is all I could read."), "read this page once")
        assert.deepStrictEqual(yield* written, [])
      }).pipe(Effect.provide(ready), Effect.scoped),
    60_000,
  )

  it.live(
    "keeps-a-note: one page, in my notes",
    () =>
      Effect.gen(function* () {
        const notion = yield* pluginClient(NotionPlugin)
        const notes = notion.WatchPages({ follow: NOTES_FOLLOW, filter: "" })
        const { total } = yield* until(notes, (page) => page.total > 0)
        const id = yield* talk("keeps-a-note")
        yield* accept(id)
        yield* saidUpTo(id, "Done with the note.")
        const after = yield* until(notes, (page) => page.total > total)
        assert.strictEqual(after.total, total + 1)
        assert.include(
          after.items.map(({ page }) => page.title),
          "The export skips the archived rows",
        )
        assert.lengthOf(yield* written, 1)
      }).pipe(Effect.provide(ready), Effect.scoped),
    60_000,
  )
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
