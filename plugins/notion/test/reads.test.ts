import { textKeyOf } from "@daive/sandbox/testing"
import {
  type FieldReadFailed,
  ME_GRANT,
  Refused,
  RemoteFailed,
  type Session,
  type Text,
  type Workspace,
} from "@daive/sdk/contracts"
import type { DeclaredToolRef } from "@daive/sdk/plugin"
import {
  Catalog,
  RemoteError,
  type SessionCall,
  SessionTools,
  type TargetKind,
  type ToolBehaviour,
} from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Stream, SubscriptionRef } from "effect"
import { NotionMessages as M } from "../src/messages.ts"
import type { Drifts } from "../src/server/application/drift.ts"
import type { Follows } from "../src/server/application/follows.ts"
import { registerKind } from "../src/server/application/kind.ts"
import type { Pages } from "../src/server/application/pages.ts"
import type { Shown } from "../src/server/application/shown.ts"
import type { HeldPage, Sources } from "../src/server/application/sources.ts"
import { FOUND_AT_MOST, registerTools } from "../src/server/application/tools.ts"
import { CUT_AT } from "../src/server/domain/reading.ts"
import {
  addressOf,
  type Follow,
  type FollowedDatabase,
  type NotionPage,
  PAGE_KIND,
  type PageText,
  parsePage,
} from "../src/shared/index.ts"
import { idOfNumber } from "./fixtures/memoryFiles.ts"

/** The doors of what Claude reads, on parts the test moves between two steps of a call. */

const [TASK, RULES, SALARY, REQUEST] = [1, 2, 3, 4].map(idOfNumber) as [
  string,
  string,
  string,
  string,
]
const SECRET_TITLE = "Salary review 2027"

const database = (id: string, source: string, outside = false) =>
  ({
    id,
    name: id === "board" ? "Sprint board" : id,
    what: {
      _tag: "Database",
      source,
      view: null,
      use: { status: null, person: null, due: null, key: "key" },
      show: [],
      notes: false,
    },
    workspace: { repo: null, name: "dashboard" },
    outside,
  }) satisfies Follow & { readonly what: FollowedDatabase }

const board = database("board", "tasks")

const pageOf = (id: string, title: string, more: Partial<NotionPage> = {}): NotionPage => ({
  id,
  title,
  url: addressOf(id),
  icon: null,
  source: null,
  key: null,
  status: null,
  group: null,
  person: null,
  due: null,
  properties: {},
  editedAt: "2026-12-23T14:02:00.000Z",
  ...more,
})
const textOf = (markdown: string): PageText => ({
  markdown,
  truncated: false,
  notShown: 0,
  comments: [],
  readAt: 0,
})

type Given = Parameters<Drifts["given"]>[0]
type Args = Readonly<Record<string, unknown>>

const world = Effect.gen(function* () {
  const held = new Map<string, HeldPage>(
    [
      {
        page: pageOf(TASK, "Export as CSV", {
          key: "TASK-31",
          source: "tasks",
          status: "In progress",
          group: "doing",
          person: "Ana",
        }),
        follow: board,
      },
      { page: pageOf(RULES, "Export\nrules"), follow: null },
      { page: pageOf(SALARY, SECRET_TITLE), follow: null },
      { page: pageOf(REQUEST, "Bigger font", { source: "requests" }), follow: null },
    ].map((one) => [one.page.id, { ...one, database: null, locked: false }]),
  )
  const texts = new Map([
    [TASK, "Users export every column."],
    [SALARY, "Nobody but me."],
  ])
  const shownNow = yield* SubscriptionRef.make<ReadonlySet<string>>(new Set([TASK, RULES]))
  const follows = yield* SubscriptionRef.make<ReadonlyArray<Follow>>([board])
  const published = yield* SubscriptionRef.make<ReadonlyArray<HeldPage>>([...held.values()])
  const state = {
    /** What was read of Notion, in order. */
    asked: [] as Array<string>,
    given: [] as Array<Given>,
    kept: [] as ReadonlyArray<string>,
    /** What happens while a page is read. */
    during: Effect.void as Effect.Effect<void>,
    marked: 0,
  }
  const setShown = (...ids: ReadonlyArray<string>) => SubscriptionRef.set(shownNow, new Set(ids))
  const has = (id: string) => SubscriptionRef.getUnsafe(shownNow).has(id)
  const shown = {
    has,
    ids: () => SubscriptionRef.getUnsafe(shownNow),
    find: (text: string) =>
      parsePage(text) ?? (text.trim().toUpperCase() === "TASK-31" && has(TASK) ? TASK : null),
    changes: Stream.map(SubscriptionRef.changes(shownNow), () => undefined),
    open: () => Effect.die("Nothing Claude does shows a page."),
  } as unknown as Shown
  const parts = {
    shown,
    follows: {
      all: () => SubscriptionRef.getUnsafe(follows),
      changes: Stream.map(SubscriptionRef.changes(follows), () => undefined),
    } as unknown as Follows,
    sources: {
      account: () => ({ user: { id: "me", name: "Sam" }, workspace: { id: "w", name: "Acme" } }),
      held: (id: string) => Effect.sync(() => held.get(id) ?? null),
      text: (id: string) =>
        Effect.sync(() => {
          const text = texts.get(id)
          return text === undefined ? null : textOf(text)
        }),
      rows: (id: string) =>
        Effect.sync(() => {
          const follow = SubscriptionRef.getUnsafe(follows).find((one) => one.id === id)
          return [...held.values()].filter(
            ({ page }) => follow?.what._tag === "Database" && page.source === follow.what.source,
          )
        }),
      published: SubscriptionRef.changes(published),
      keep: (ids: ReadonlyArray<string>) =>
        Effect.sync(() => {
          state.kept = ids
        }),
    } as unknown as Sources,
    pages: {
      title: (id: string) =>
        Effect.suspend(() => {
          state.asked.push(`title ${id}`)
          const one = held.get(id)
          return one === undefined
            ? Effect.fail(new Refused({ message: M.text("state.notFound") }))
            : Effect.succeed({ title: one.page.title, icon: null })
        }),
      read: (id: string, options?: { readonly transcript?: boolean }) =>
        Effect.gen(function* () {
          state.asked.push(`read ${id}`)
          yield* state.during
          const one = held.get(id)
          if (one === undefined) return yield* new Refused({ message: M.text("state.notFound") })
          const text = texts.get(id) ?? ""
          return {
            held: one,
            text: textOf(options?.transcript === true ? `${text}\nAna: hello` : text),
            fromCopy: false,
          }
        }),
    } as unknown as Pages,
    drifts: {
      given: (one: Given) => Effect.sync(() => void state.given.push(one)),
    } as unknown as Drifts,
  }
  return { ...parts, state, held, texts, setShown, followNow: follows, published }
})
type World = Effect.Success<typeof world>

/** The tools, called as a session of Daive calls one: its card when it asks, then its handler. */
const toolsOf = (all: World) =>
  Effect.gen(function* () {
    const behaviours = new Map<string, ToolBehaviour<never>>()
    const unreachable = new RemoteError({ reason: "unreachable", status: null, code: null })
    yield* registerTools({
      ...all,
      api: {
        search: (_connection: unknown, words: string) =>
          words === "down"
            ? Effect.fail(unreachable)
            : Effect.succeed([
                { id: SALARY, title: SECRET_TITLE, url: addressOf(SALARY), kind: "page" },
                { id: TASK, title: "Export as CSV", url: addressOf(TASK), kind: "page" },
              ]),
      } as never,
      connection: {
        current: Effect.succeed({}),
        failedOf: () =>
          new RemoteFailed({ message: { literal: "Not reached." }, reason: "unreachable" }),
      } as never,
    }).pipe(
      Effect.provide(
        Layer.mock(SessionTools, {
          register: <P>(tool: DeclaredToolRef<P>, behaviour: ToolBehaviour<NoInfer<P>>) =>
            Effect.sync(() => void behaviours.set(tool.name, behaviour as ToolBehaviour<never>)),
        }),
      ),
    )
    const call = (
      name: string,
      given: Args,
      options: {
        readonly behind?: "me" | "nobody"
        /** What I do on the card; a call that must not ask has none. */
        readonly answer?: Effect.Effect<"yes" | "no">
      } = {},
    ) =>
      Effect.gen(function* () {
        const tool = behaviours.get(name)
        if (tool === undefined) return yield* Effect.die(`No tool ${name}`)
        const args = given as never
        const from: SessionCall = {
          caller: "Session",
          session: {
            id: "s1",
            grant: { ...ME_GRANT, behind: options.behind ?? "me" },
          } as unknown as Session,
          markOutside: Effect.sync(() => void all.state.marked++),
        }
        const asks =
          tool.confirm !== undefined &&
          (tool.confirm.when === undefined ||
            (yield* Effect.mapError(tool.confirm.when(args, from), ({ reason }) => ({
              message: reason,
            }))))
        if (tool.confirm !== undefined && asks) {
          const preview = yield* Effect.mapError(tool.confirm.preview(args, from), (failed) => ({
            message: `refused: ${failed.reason}`,
          }))
          if (options.answer === undefined) return yield* Effect.die("It asked me.")
          if ((yield* options.answer) === "no") return { preview, said: "declined" }
          return { preview, said: String(yield* tool.handler(args, { ...from, asked: true })) }
        }
        return { preview: null, said: String(yield* tool.handler(args, from)) }
      })
    const refusal = (...input: Parameters<typeof call>) =>
      Effect.map(Effect.flip(call(...input)), ({ message }) => message)
    return { call, refusal }
  })

const yes = Effect.succeed("yes" as const)
const no = Effect.succeed("no" as const)

describe("read_page", () => {
  it.effect("reads a page shown without asking, by its key, its address or its title", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { call } = yield* toolsOf(all)
      for (const page of ["task-31", TASK, addressOf(TASK), "Export as CSV"]) {
        const { preview, said } = yield* call("read_page", { page })
        assert.isNull(preview)
        assert.include(said, "Users export every column.")
      }
      assert.deepStrictEqual(all.state.given.at(-1), {
        page: TASK,
        snapshot: {
          title: "Export as CSV",
          status: "In progress",
          statusOf: null,
          text: "Users export every column.",
        },
        session: "s1",
      })
      assert.strictEqual(all.state.marked, 0)
      assert.isFalse(all.state.asked.some((one) => one.startsWith("title")))
    }),
  )

  it.effect("asks me for any other, the title on my card alone", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { call } = yield* toolsOf(all)
      const declined = yield* call("read_page", { page: addressOf(SALARY) }, { answer: no })
      assert.strictEqual(declined.preview?.target?.label, SECRET_TITLE)
      assert.deepStrictEqual(all.state.asked, [`title ${SALARY}`])

      const { said } = yield* call("read_page", { page: SALARY }, { answer: yes })
      assert.include(said, "Nobody but me.")
      assert.include(said, "read this page once")
      // It is not watched, nor shown: the next read asks again.
      assert.deepStrictEqual(all.state.given, [])
      const again = yield* call("read_page", { page: SALARY }, { answer: no })
      assert.isNotNull(again.preview)
    }),
  )

  it.effect("says on the card that it would read a transcript too", () =>
    Effect.gen(function* () {
      const { call } = yield* toolsOf(yield* world)
      const asked = { page: SALARY, transcript: true }
      const { preview } = yield* call("read_page", asked, { answer: no })
      assert.deepStrictEqual(
        preview?.facts.map(({ label }) => textKeyOf(label)),
        ["notion.read.notShown", "notion.read.transcript"],
      )
    }),
  )

  it.effect("refuses before any card, nor a read, when nobody is behind the session", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { call, refusal } = yield* toolsOf(all)
      const message = yield* refusal("read_page", { page: SALARY }, { behind: "nobody" })
      assert.include(message, "Nobody is behind")
      assert.deepStrictEqual(all.state.asked, [])
      const { said } = yield* call("read_page", { page: TASK }, { behind: "nobody" })
      assert.include(said, "Users export every column.")
    }),
  )

  it.effect("gives nothing of a page taken back while it was read", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { refusal } = yield* toolsOf(all)
      all.state.during = all.setShown()
      const message = yield* refusal("read_page", { page: TASK })
      assert.include(message, "nothing was read")
      assert.deepStrictEqual(all.state.given, [])
    }),
  )

  it.effect("names nothing of a page that a key or a title does not find among those shown", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { refusal } = yield* toolsOf(all)
      const unknown = yield* refusal("read_page", { page: "No such page" })
      assert.strictEqual(yield* refusal("read_page", { page: SECRET_TITLE }), unknown)
      assert.deepStrictEqual(all.state.asked, [])
    }),
  )

  it.effect("keeps the start of a text read in pieces, and leaves a transcript out of it", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { call, refusal } = yield* toolsOf(all)
      yield* call("read_page", { page: TASK, transcript: true })
      assert.strictEqual(all.state.given.at(-1)?.snapshot.text, "Users export every column.")

      all.texts.set(TASK, "line\n".repeat(CUT_AT / 4))
      const first = yield* call("read_page", { page: TASK })
      const from = Number(/from: (\d+)/.exec(first.said)?.[1])
      assert.strictEqual(all.state.given.length, 2)
      const rest = yield* call("read_page", { page: TASK, from })
      assert.notInclude(rest.said, "Read on")
      assert.strictEqual(all.state.given.length, 2)
      assert.include(yield* refusal("read_page", { page: TASK, from: 1e9 }), "nothing is left")
    }),
  )

  it.effect("marks the session when people outside write there, out of its view too", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { call } = yield* toolsOf(all)
      yield* SubscriptionRef.set(all.followNow, [board, database("asked", "requests", true)])
      yield* call("read_page", { page: REQUEST }, { answer: yes })
      assert.strictEqual(all.state.marked, 1)
      yield* call("read_page", { page: TASK })
      assert.strictEqual(all.state.marked, 1)
      // Under which page this one is, nobody says: it may be one they write in.
      yield* call("read_page", { page: RULES })
      assert.strictEqual(all.state.marked, 2)
      yield* SubscriptionRef.set(all.followNow, [board])
      yield* call("read_page", { page: RULES })
      assert.strictEqual(all.state.marked, 2)
    }),
  )
})

describe("search_pages and list_rows", () => {
  it.effect("find pages shown alone, whatever the copy holds", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { call } = yield* toolsOf(all)
      assert.include((yield* call("search_pages", { words: "export" })).said, "TASK-31")
      const { said } = yield* call("search_pages", { words: "salary" })
      assert.notInclude(said, "2027")
      assert.deepStrictEqual(all.state.asked, [])
    }),
  )

  it.effect("search all my Notion with my yes only, its words on the card", () =>
    Effect.gen(function* () {
      const { call, refusal } = yield* toolsOf(yield* world)
      const everywhere = { words: " salary  review ", everywhere: true }
      const { preview, said } = yield* call("search_pages", everywhere, { answer: yes })
      assert.deepStrictEqual(
        preview?.facts[0]?.label,
        M.text("search.asks", { words: "salary review" }),
      )
      assert.include(said, SECRET_TITLE)
      assert.include(said, '"shown": false')
      assert.include(yield* refusal("search_pages", everywhere, { behind: "nobody" }), "Nobody")
      assert.include(
        yield* refusal("search_pages", { words: "down", everywhere: true }, { answer: yes }),
        "Not reached.",
      )
      assert.include(yield* refusal("search_pages", { words: " ", everywhere: true }), "Give")
    }),
  )

  it.effect("list the rows of what I follow by its name, with a filter", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { call, refusal } = yield* toolsOf(all)
      const list = (follow: string, filter: string) => call("list_rows", { follow, filter })
      assert.include((yield* list("sprint board", "status:doing")).said, "TASK-31")
      assert.include((yield* list("Sprint board", "status:done")).said, "No row")
      assert.include(yield* refusal("list_rows", { follow: "Pay", filter: "" }), "Sprint board")
      assert.include(
        yield* refusal("list_rows", { follow: "Sprint board", filter: "status:(" }),
        "cannot be read",
      )
      const many = Array.from({ length: FOUND_AT_MOST + 5 }, (_, n) => idOfNumber(100 + n))
      const [one] = all.held.values()
      for (const id of many) {
        if (one !== undefined) all.held.set(id, { ...one, page: { ...one.page, id } })
      }
      yield* all.setShown(TASK, ...many)
      const { said } = yield* list("Sprint board", "")
      assert.include(said, `The ${FOUND_AT_MOST} edited last, of ${FOUND_AT_MOST + 6}`)
    }),
  )
})

describe("the kind notion.page", () => {
  /** The kind as the catalog holds it, and what it publishes. */
  const kindOf = (all: World) =>
    Effect.gen(function* () {
      const registered: { kind?: TargetKind<HeldPage> } = {}
      const published = yield* SubscriptionRef.make<ReadonlyArray<HeldPage>>([])
      yield* registerKind(all).pipe(
        Effect.provide(
          Layer.mock(Catalog, {
            registerTargetKind: (kind) =>
              Effect.sync(() => {
                registered.kind = kind
              }),
            publish: (_kind, entities) =>
              entities.pipe(
                Stream.runForEach((held) =>
                  SubscriptionRef.set(published, held as unknown as ReadonlyArray<HeldPage>),
                ),
                Effect.forkScoped,
                Effect.asVoid,
              ),
          }),
        ),
      )
      const { kind } = registered
      if (kind === undefined) return yield* Effect.die("No kind.")
      const task = all.held.get(TASK)
      if (task === undefined) return yield* Effect.die("No page.")
      const publishes = (test: (ids: ReadonlyArray<string>) => boolean) =>
        SubscriptionRef.changes(published).pipe(
          Stream.map((held) => held.map(({ page }) => page.id)),
          Stream.filter(test),
          Stream.runHead,
        )
      return { kind, task, publishes }
    })
  const keyOf = (failed: { readonly message: Text }) => textKeyOf(failed.message)

  it.effect("refuses a page not shown at each door, before anything is read", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { kind } = yield* kindOf(all)
      const salary = all.held.get(SALARY)
      assert.isDefined(salary)
      if (salary === undefined) return
      assert.strictEqual(keyOf(yield* Effect.flip(kind.resolve(SALARY))), "notion.shown.notShown")
      for (const name of ["text", "comments"]) {
        const read = kind.fields[name]?.read?.(salary) ?? Effect.die("Not lazy.")
        const failed: FieldReadFailed = yield* Effect.flip(read)
        assert.strictEqual(keyOf(failed), "notion.shown.notShown")
      }
      assert.deepStrictEqual(all.state.asked, [])
      assert.deepStrictEqual(all.state.given, [])
    }),
  )

  it.effect("refuses one taken back while it was read", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { kind, task } = yield* kindOf(all)
      all.texts.delete(TASK)
      all.held.delete(TASK)
      all.state.during = Effect.andThen(
        all.setShown(),
        Effect.sync(() => void all.held.set(TASK, task)),
      )
      assert.strictEqual(keyOf(yield* Effect.flip(kind.resolve(TASK))), "notion.shown.notShown")
      yield* all.setShown(TASK)
      const text = kind.fields.text?.read?.(task) ?? Effect.die("Not lazy.")
      assert.strictEqual(keyOf(yield* Effect.flip(text)), "notion.shown.notShown")
      assert.deepStrictEqual(all.state.given, [])
    }),
  )

  it.effect("gives the text of one shown, and tells what was given", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { kind, task } = yield* kindOf(all)
      const text = yield* kind.fields.text?.read?.(task) ?? Effect.die("Not lazy.")
      assert.strictEqual(text, "Users export every column.")
      assert.strictEqual(all.state.given[0]?.session, null)
      // Gone from Notion, though I opened it.
      const gone = idOfNumber(9)
      yield* all.setShown(gone)
      assert.strictEqual(keyOf(yield* Effect.flip(kind.resolve(gone))), "notion.kind.missing")
    }),
  )

  it.effect("names a page by its key, never by its title, and asks Notion nothing to parse", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { kind, task } = yield* kindOf(all)
      const parse = (text: string) => kind.parse?.(text) ?? Effect.die("No parse.")
      const rules = all.held.get(RULES)
      assert.strictEqual(kind.identify(task).name, "TASK-31")
      if (rules !== undefined) {
        const { name, label } = kind.identify(rules)
        assert.strictEqual(name, "notion-00000000")
        assert.strictEqual(label, "Export rules")
        const untitled = { ...rules, page: { ...rules.page, title: " " } }
        assert.strictEqual(kind.identify(untitled).label, name)
      }
      assert.deepStrictEqual(yield* parse(addressOf(SALARY)), { kind: PAGE_KIND, id: SALARY })
      assert.deepStrictEqual(yield* parse("TASK-31"), { kind: PAGE_KIND, id: TASK })
      const withView = `${addressOf(SALARY)}?v=${SALARY.replaceAll("-", "")}`
      for (const text of [SALARY, withView, "https://example.com/x", "TASK-99", "hello"]) {
        assert.isNull(yield* parse(text))
      }
      assert.deepStrictEqual(kind.mentions?.("ana/task-31-export"), [TASK])
      assert.deepStrictEqual(kind.mentions?.("task-310-or-xtask-31-utf-8"), [])
      assert.deepStrictEqual(all.state.asked, [])
    }),
  )

  it.effect("goes to the folder of what it is followed by, else asks", () =>
    Effect.gen(function* () {
      const all = yield* world
      const { kind, task } = yield* kindOf(all)
      const folder = { id: "w1", name: "dashboard", remote: null } as unknown as Workspace
      assert.deepStrictEqual(kind.workspaceFor(task, [folder]), { _tag: "Found", workspace: "w1" })
      const pick = { _tag: "Pick", options: ["w1"], linked: [] } as const
      assert.deepStrictEqual(kind.workspaceFor({ ...task, follow: null }, [folder]), pick)
      const other = { ...folder, name: "api" } as Workspace
      assert.deepStrictEqual(kind.workspaceFor(task, [other]), pick)
    }),
  )

  it.effect("publishes what is shown alone, in each followed database it is a row of", () =>
    Effect.gen(function* () {
      const all = yield* world
      yield* SubscriptionRef.set(all.followNow, [board, database("mine", "tasks")])
      const { kind, task, publishes } = yield* kindOf(all)
      yield* publishes((ids) => ids.length === 2 && ids.includes(TASK) && ids.includes(RULES))
      assert.deepStrictEqual(kind.groups?.of(task), ["board", "mine"])
      yield* all.setShown(RULES)
      yield* publishes((ids) => ids.length === 1 && ids[0] === RULES)

      yield* kind.follow?.({
        groups: ["board"],
        views: [],
        targets: [{ id: RULES, label: null }],
      }) ?? Effect.void
      assert.deepStrictEqual(all.state.kept, [RULES])
      assert.strictEqual(kind.whoOf?.(task), "Ana")
      assert.deepStrictEqual(kind.stagesOf?.(task), ["doing"])
    }),
  )
})
