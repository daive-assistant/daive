import { fileURLToPath } from "node:url"
import {
  coreClient,
  HeldSessions,
  pluginClient,
  saveSecret,
  TestApp,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import {
  Allow,
  type CatalogSnapshot,
  Deny,
  ME_GRANT,
  type Session,
  type SessionEntry,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Stream } from "effect"
import {
  BOARD_ROWS,
  EXPORT_RULES,
  FAKE_TOKEN,
  LOGIN_NEED,
  PASSKEY,
  SALARY,
  SALARY_ADDRESS,
  seededFollows,
  taskId,
} from "../src/sandbox/world.ts"
import {
  addressOf,
  NotionPlugin,
  type NotionReady,
  type NotionState,
  PAGE_KIND,
} from "../src/shared/index.ts"
import { fakeNotion } from "./fakeNotion.ts"

/**
 * « Shown to Claude », through the real app against the fake Notion: every door by which a page I
 * have not shown could reach Claude, called by a scripted Claude Code in a session. « Salary
 * review 2027 » is never shown. Never the real Notion.
 */

// The real app, reading its fake Notion: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
const SALARY_TEXT = "Nobody but me should read this."
/** The row « Sprint board » leaves out. */
const QUEUE = taskId(37)
const TASK = taskId(31)

const readyOf = (state: NotionState): NotionReady | null => (state._tag === "Ready" ? state : null)

/** The plugin on the fake, following « Sprint board » and « Notes » as I would have, once read. */
const connect = (allowWrites = false) =>
  Effect.gen(function* () {
    const fake = yield* fakeNotion
    const core = yield* coreClient
    yield* core.SetPluginSettings({
      plugin: "notion",
      values: { url: fake.url, allowWrites },
    })
    yield* saveSecret({ owner: "notion", name: "token", value: FAKE_TOKEN })
    const notion = yield* pluginClient(NotionPlugin)
    for (const follow of seededFollows(null)) yield* notion.SaveFollow({ ...follow, id: null })
    yield* until(notion.WatchNotion(), (state) => {
      const followed = readyOf(state)?.followed ?? []
      return followed.length === 2 && followed.every((one) => !one.reading && one.rows > 0)
    })
    yield* shownIs(TASK, true)
    return { fake, core, notion }
  })

/** Waits until the catalog gives the page `id`, or refuses it. */
const shownIs = (id: string, shown: boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* until(
      core.WatchTargets({ refs: [{ kind: PAGE_KIND, id }] }),
      ([one]: ReadonlyArray<TargetLookup>) => one?._tag === (shown ? "Found" : "Gone"),
    )
  })

const session = (options: { readonly nobody?: boolean; readonly tools?: Array<string> } = {}) =>
  Effect.gen(function* () {
    const { id } = yield* (yield* HeldSessions).create({
      grant: options.nobody === true ? { ...ME_GRANT, behind: "nobody" } : ME_GRANT,
      cwd: PLUGIN,
      // The mode that allows the most: a card is asked all the same.
      permissionMode: "auto",
      tools: options.tools ?? [],
    })
    return id
  })

const call = (id: string, tool: string, args: unknown) =>
  Effect.flatMap(coreClient, (core) =>
    core.SendToSession({ id, text: `call notion_${tool} ${JSON.stringify(args)}` }),
  )

/**
 * All the session `id` holds up to the end of its `turns`-th turn, but its cards, which I alone
 * see: what Claude knows.
 */
const known = (id: string, turns: number) =>
  Effect.gen(function* () {
    let finished = 0
    const entries: ReadonlyArray<SessionEntry> = yield* (yield* coreClient)
      .WatchSession({ id })
      .pipe(
        Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === turns),
        Stream.runCollect,
        Effect.timeout("30 seconds"),
      )
    return entries
      .flatMap(({ event }) => (event._tag === "PermissionAsked" ? [] : [JSON.stringify(event)]))
      .join("\n")
  })

const waitingOn = (id: string) =>
  Effect.gen(function* () {
    const all = yield* until((yield* coreClient).WatchSessions(), (every: ReadonlyArray<Session>) =>
      every.some((one) => one.id === id && one.pending.length > 0),
    )
    const request = all.find((one) => one.id === id)?.pending[0]
    return request ?? (yield* Effect.die("The session asks nothing."))
  })

const answer = (id: string, requestId: string, yes: boolean) =>
  Effect.flatMap(coreClient, (core) =>
    core.AnswerPermission({
      id,
      requestId,
      decision: yes ? new Allow({ always: true }) : new Deny({ reason: "" }),
    }),
  )

const app = TestApp({ plugins: [PLUGIN] })

describe("a page I have not shown", () => {
  it.live("is read with my yes alone, each time, and its title stays mine when I say no", () =>
    Effect.gen(function* () {
      const { fake, notion } = yield* connect()
      const id = yield* session()

      yield* call(id, "read_page", { page: addressOf(SALARY.id) })
      const request = yield* waitingOn(id)
      assert.deepStrictEqual(request.preview?.target, {
        kind: PAGE_KIND,
        id: SALARY.id,
        label: SALARY.title,
      })
      assert.strictEqual(textKeyOf(request.preview?.label), "notion.read.title")
      assert.strictEqual(textKeyOf(request.yes), "notion.read.allow")
      assert.deepStrictEqual(request.grants, [])
      yield* answer(id, request.id, false)
      const after = yield* known(id, 1)
      assert.notInclude(after, "Salary")
      assert.notInclude(after, SALARY_TEXT)
      // Its text was not even asked for.
      assert.strictEqual(yield* fake.askedOf("GET /v1/comments"), 0)

      yield* call(id, "read_page", { page: SALARY.id })
      yield* answer(id, (yield* waitingOn(id)).id, true)
      assert.include(yield* known(id, 2), SALARY_TEXT)

      // That yes, « always » included, was for that read: it shows nothing.
      yield* shownIs(SALARY.id, false)
      const state = yield* until(notion.WatchNotion(), (one) => readyOf(one) !== null)
      assert.deepStrictEqual(readyOf(state)?.opened, [])
      yield* call(id, "read_page", { page: SALARY.id })
      yield* answer(id, (yield* waitingOn(id)).id, false)
      yield* known(id, 3)
    }).pipe(Effect.provide(app), Effect.scoped),
  )

  it.live("is refused without a card in a session nobody is behind, not one I have shown", () =>
    Effect.gen(function* () {
      const { fake, core } = yield* connect()
      const id = yield* session({ nobody: true })
      const pages = yield* fake.askedOf("GET /v1/pages/{id}")
      yield* call(id, "read_page", { page: SALARY.id })
      const said = yield* known(id, 1)
      assert.include(said, "Nobody is behind this session")
      assert.notInclude(said, "Salary")
      assert.strictEqual(yield* fake.askedOf("GET /v1/pages/{id}"), pages)
      yield* call(id, "search_pages", { words: "salary", everywhere: true })
      assert.notInclude(yield* known(id, 2), SALARY.title)
      assert.strictEqual(yield* fake.askedOf("POST /v1/search"), 0)
      const all = yield* until(core.WatchSessions(), () => true)
      assert.deepStrictEqual(all.find((one) => one.id === id)?.pending, [])

      yield* call(id, "read_page", { page: "TASK-31" })
      assert.include(yield* known(id, 3), "Users can download the rows they see")
    }).pipe(Effect.provide(app), Effect.scoped),
  )

  it.live("is given by no door of the catalog: resolve, its text, its comments, its address", () =>
    Effect.gen(function* () {
      const { core } = yield* connect()
      const target = { kind: PAGE_KIND, id: SALARY.id }
      const [found] = yield* core.ListTargets({ refs: [target] })
      assert.strictEqual(found?._tag, "Gone")
      if (found?._tag === "Gone") {
        assert.strictEqual(textKeyOf(found.reason), "notion.shown.notShown")
      }
      const reads = yield* core.ListLaunchReads({
        reads: ["text", "comments"].map((field) => ({ _tag: "Field", target, field })),
      })
      assert.deepStrictEqual(
        reads.map(({ state }) => (state._tag === "Failed" ? textKeyOf(state.reason) : state._tag)),
        ["notion.shown.notShown", "notion.shown.notShown"],
      )
      assert.deepStrictEqual(yield* core.ListParsedTargets({ text: SALARY_ADDRESS }), [])

      // The same doors, on a page I follow.
      const [text] = yield* core.ListLaunchReads({
        reads: [{ _tag: "Field", target: { kind: PAGE_KIND, id: TASK }, field: "text" }],
      })
      assert.include(JSON.stringify(text?.state), "Users can download the rows they see")
      const [parsed] = yield* core.ListParsedTargets({ text: addressOf(TASK) })
      assert.strictEqual(parsed?.label, "TASK-31")
    }).pipe(Effect.provide(app), Effect.scoped),
  )

  it.live("stays so when a page that is shown names it, holds it, or is beside it in a view", () =>
    Effect.gen(function* () {
      const { notion } = yield* connect()
      const id = yield* session()
      yield* notion.OpenPage({ id: LOGIN_NEED.id })
      yield* shownIs(LOGIN_NEED.id, true)
      yield* call(id, "read_page", { page: LOGIN_NEED.id })
      yield* call(id, "read_page", { page: "TASK-31" })
      const said = yield* known(id, 2)
      assert.include(said, PASSKEY.id.replaceAll("-", ""))
      assert.include(said, EXPORT_RULES.id.replaceAll("-", ""))
      for (const other of [PASSKEY.id, EXPORT_RULES.id, QUEUE]) yield* shownIs(other, false)
      yield* call(id, "read_page", { page: addressOf(PASSKEY.id) })
      yield* answer(id, (yield* waitingOn(id)).id, false)
      yield* known(id, 3)
    }).pipe(Effect.provide(app), Effect.scoped),
  )

  it.live("is not found by a search, but one of all my Notion I agreed to", () =>
    Effect.gen(function* () {
      yield* connect()
      const id = yield* session()
      yield* call(id, "search_pages", { words: "salary" })
      yield* call(id, "search_pages", { words: "queue" })
      const said = yield* known(id, 2)
      assert.notInclude(said, SALARY.title)
      assert.notInclude(said, "Move the queue")

      yield* call(id, "search_pages", { words: "salary", everywhere: true })
      const request = yield* waitingOn(id)
      assert.deepStrictEqual(request.preview?.facts[0]?.label, {
        key: "notion.search.asks",
        params: { words: "salary" },
      })
      yield* answer(id, request.id, true)
      const found = yield* known(id, 3)
      assert.include(found, SALARY.title)
      assert.notInclude(found, SALARY_TEXT)
      yield* shownIs(SALARY.id, false)
    }).pipe(Effect.provide(app), Effect.scoped),
  )

  it.live("is refused for a write before any card, writing on", () =>
    Effect.gen(function* () {
      const { fake, core } = yield* connect(true)
      const id = yield* session({ tools: ["notion_add_to_page"] })
      yield* call(id, "add_to_page", { target: addressOf(SALARY.id), text: "Hello" })
      const said = yield* known(id, 1)
      assert.include(said, "does not name exactly one target")
      assert.notInclude(said, SALARY.title)
      const all = yield* until(core.WatchSessions(), () => true)
      assert.deepStrictEqual(all.find((one) => one.id === id)?.pending, [])
      assert.deepStrictEqual(fake.writes, [])
    }).pipe(Effect.provide(app), Effect.scoped),
  )
})

describe("a page I take back", () => {
  it.live("is written no more once taken back while its card waits", () =>
    Effect.gen(function* () {
      const { fake, notion } = yield* connect(true)
      yield* notion.OpenPage({ id: LOGIN_NEED.id })
      yield* shownIs(LOGIN_NEED.id, true)
      const id = yield* session({ tools: ["notion_add_to_page"] })
      yield* call(id, "add_to_page", { target: addressOf(LOGIN_NEED.id), text: "Hello" })
      const request = yield* waitingOn(id)
      yield* notion.ClosePage({ id: LOGIN_NEED.id })
      yield* answer(id, request.id, true)
      assert.include(yield* known(id, 1), "does not name exactly one target")
      assert.deepStrictEqual(fake.writes, [])
    }).pipe(Effect.provide(app), Effect.scoped),
  )

  it.live("asks again at once, and leaves the catalog", () =>
    Effect.gen(function* () {
      const { core, notion } = yield* connect()
      const id = yield* session()
      yield* notion.OpenPage({ id: LOGIN_NEED.id })
      yield* call(id, "read_page", { page: LOGIN_NEED.id })
      assert.include(yield* known(id, 1), "People forget their password.")

      yield* notion.ClosePage({ id: LOGIN_NEED.id })
      const [gone] = yield* core.ListTargets({ refs: [{ kind: PAGE_KIND, id: LOGIN_NEED.id }] })
      assert.strictEqual(gone?._tag, "Gone")
      yield* call(id, "read_page", { page: LOGIN_NEED.id })
      yield* answer(id, (yield* waitingOn(id)).id, false)
      yield* known(id, 2)

      // What I stop following, too.
      const state = yield* until(notion.WatchNotion(), (one) => readyOf(one) !== null)
      const board = readyOf(state)?.followed.find((one) => one.follow.name === "Sprint board")
      yield* notion.RemoveFollow({ id: board?.follow.id ?? "" })
      const [task] = yield* core.ListTargets({ refs: [{ kind: PAGE_KIND, id: TASK }] })
      assert.strictEqual(task?._tag, "Gone")
    }).pipe(Effect.provide(app), Effect.scoped),
  )
})

describe("what I follow", () => {
  it.live("is listed with a filter, and offered as targets and as a group of a space", () =>
    Effect.gen(function* () {
      const { core } = yield* connect()
      const id = yield* session()
      yield* call(id, "list_rows", { follow: "Sprint board", filter: "" })
      yield* call(id, "list_rows", { follow: "sprint board", filter: "status:doing AND person:me" })
      const [every = "", mine = ""] = (yield* known(id, 2))
        .split("\n")
        .filter((one) => one.includes("latest edit first"))
      assert.include(every, `${BOARD_ROWS} found`)
      assert.include(mine, "TASK-34")
      assert.notInclude(mine, "TASK-33")

      const catalog = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
        it.targetKinds.some((one) => one.kind === PAGE_KIND),
      )
      const kind = catalog.targetKinds.find((one) => one.kind === PAGE_KIND)
      assert.deepStrictEqual(
        kind?.stages.map((stage) => stage.id),
        ["todo", "doing", "done"],
      )
      const [task] = yield* core.ListTargets({ refs: [{ kind: PAGE_KIND, id: TASK }] })
      assert.strictEqual(task?._tag, "Found")
      if (task?._tag !== "Found") return
      const { snapshot } = task
      assert.strictEqual(snapshot.name, "TASK-31")
      assert.strictEqual(snapshot.who, "Ana")
      assert.strictEqual(snapshot.groups?.length, 1)
      assert.deepStrictEqual(snapshot.stages, ["doing"])
    }).pipe(Effect.provide(app), Effect.scoped),
  )
})
