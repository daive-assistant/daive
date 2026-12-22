import { existsSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp, textKeyOf, until } from "@daive/sandbox/testing"
import { newDraftId, type Session, type SessionEntry } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import sandbox, { EVENING_LIST, MERGED_YESTERDAY } from "../src/sandbox/index.ts"
import { AUTHOR_TOOLS, authorInstructions } from "../src/server/application/Author.ts"
import { SchedulesPlugin, textOf } from "../src/shared/index.ts"

const FIXTURE = fileURLToPath(new URL("./fixtures/team", import.meta.url))

const clients = Effect.gen(function* () {
  const core = yield* coreClient
  const schedules = yield* pluginClient(SchedulesPlugin)
  return { core, schedules }
})
type Clients = Effect.Success<typeof clients>

/** `body` on the real app of the fixture project, on a home of its own with the workspace `api`. */
const withApp = <A, E, R>(
  body: (app: Clients & { readonly home: string }) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-sched-" }))
    const home = join(root, "home")
    yield* fs.makeDirectory(join(home, "user-home", "api"), { recursive: true })
    return yield* Effect.gen(function* () {
      const app = yield* clients
      yield* app.core.AddWorkspace({ path: "~/api" })
      yield* until(app.core.WatchWorkspaces(), (all) => all.some((one) => one.id === "api"))
      return yield* body({ ...app, home })
    }).pipe(
      Effect.provide(
        TestApp({ home, project: FIXTURE, conversations: sandbox.conversations ?? [] }),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const newId = () => newDraftId(Date.now(), Math.random())

const schedulesNow = ({ schedules }: Clients) => until(schedules.WatchSchedules(), () => true)
const rulesNow = ({ core }: Clients) =>
  Effect.map(
    until(core.WatchAutomations(), () => true),
    (view) => view.rules.filter((rule) => rule.owner === "schedules"),
  )
const draftsNow = ({ schedules }: Clients) => until(schedules.WatchScheduleDrafts(), () => true)

/** The session `id` once `ok` holds of it. */
const sessionWhen = ({ core }: Clients, id: string, ok: (one: Session) => boolean) =>
  Effect.gen(function* () {
    const all = yield* until(core.WatchSessions(), (list) =>
      list.some((one) => one.id === id && ok(one)),
    )
    const found = all.find((one) => one.id === id)
    if (found === undefined) throw new Error(`no session ${id}`)
    return found
  })

describe("the draft of a new schedule", () => {
  it.live(
    "runs nothing, then becomes a schedule by my Create alone, asking me first",
    () =>
      withApp((app) =>
        Effect.gen(function* () {
          const { schedules, home } = app
          const id = newId()
          const made = yield* schedules.CreateScheduleDraft({
            id,
            document: MERGED_YESTERDAY,
            origin: "copy:merged-yesterday",
          })
          assert.strictEqual(
            made.file,
            join(home, "data", "schedules", "drafts", id, "schedule.json"),
          )
          const [summary] = yield* draftsNow(app)
          assert.deepStrictEqual(
            [summary?.id, summary?.title, summary?.origin],
            [id, "Merged yesterday", "copy:merged-yesterday"],
          )
          // A whole document, valid, with a time to come: no schedule, no rule, no file of the project.
          assert.deepStrictEqual(yield* schedulesNow(app), [])
          assert.deepStrictEqual(yield* rulesNow(app), [])
          assert.isFalse(existsSync(join(home, "authored", "schedules", "merged-yesterday.json")))

          // What the editor did not read is never written over.
          const later = { ...MERGED_YESTERDAY, label: "Merged" }
          const written = yield* schedules.WriteScheduleDraft({
            id,
            document: later,
            base: made.digest,
          })
          assert.strictEqual(written.document?.label, "Merged")
          yield* Effect.flip(
            schedules.WriteScheduleDraft({ id, document: MERGED_YESTERDAY, base: made.digest }),
          )

          const entry = yield* schedules.PromoteScheduleDraft({ id, document: later })
          assert.deepStrictEqual([entry.name, entry.here?.on], ["merged", true])
          const rules = yield* until(app.core.WatchAutomations(), (view) =>
            view.rules.some((rule) => rule.owner === "schedules"),
          )
          assert.deepStrictEqual(
            rules.rules
              .filter((rule) => rule.owner === "schedules")
              .map((rule) => [rule.id, rule.standing]),
            [["merged", "ask"]],
          )
          assert.deepStrictEqual(yield* draftsNow(app), [])
        }),
      ),
    60_000,
  )

  it.live(
    "stays when Create is refused, and goes when I discard it",
    () =>
      withApp((app) =>
        Effect.gen(function* () {
          const { schedules } = app
          const id = newId()
          const often = { ...MERGED_YESTERDAY, when: { _tag: "Every", minutes: 60 } } as const
          yield* schedules.CreateScheduleDraft({ id, document: often, origin: null })
          const refused = yield* Effect.flip(
            schedules.PromoteScheduleDraft({ id, document: often }),
          )
          assert.strictEqual(textKeyOf(refused), "schedules.refused.tooOften")
          assert.deepStrictEqual(yield* schedulesNow(app), [])
          assert.strictEqual((yield* draftsNow(app)).length, 1)
          yield* schedules.DiscardScheduleDraft({ id })
          assert.deepStrictEqual(yield* draftsNow(app), [])
        }),
      ),
    60_000,
  )

  it.live(
    "is written by Claude, which creates nothing and leaves the file of what I created alone",
    () =>
      withApp((app) =>
        Effect.gen(function* () {
          const { schedules, core, home } = app
          const id = newId()
          yield* schedules.CreateScheduleDraft({ id, document: MERGED_YESTERDAY, origin: null })
          const { session } = yield* schedules.OpenAuthor({ draft: id })
          const opened = yield* sessionWhen(app, session, () => true)
          assert.strictEqual(opened.cwd, join(home, "data", "schedules", "drafts", id))

          yield* core.SendToSession({ id: session, text: "Every evening, what I left unfinished." })
          const entries = yield* core.WatchSession({ id: session }).pipe(
            Stream.takeUntil((entry: SessionEntry) => entry.event._tag === "TurnFinished"),
            Stream.runCollect,
            Effect.timeout("20 seconds"),
          )
          const failed = [...entries].filter(
            ({ event }) => event._tag === "ToolResult" && event.isError === true,
          )
          assert.deepStrictEqual(failed, [])
          // The form follows what it wrote; nothing exists yet.
          const state = yield* until(
            schedules.WatchScheduleDraft({ id }),
            (one) => one._tag === "Draft" && one.entry.document?.label === EVENING_LIST.label,
          )
          assert.deepStrictEqual(
            state._tag === "Draft" && state.entry.document !== null
              ? textOf(state.entry.document)
              : null,
            textOf(EVENING_LIST),
          )
          assert.deepStrictEqual(yield* schedulesNow(app), [])
          assert.deepStrictEqual(yield* rulesNow(app), [])

          // Created, its conversation leaves for an empty folder: never the project's schedules.
          const entry = yield* schedules.PromoteScheduleDraft({ id, document: EVENING_LIST })
          const moved = yield* sessionWhen(app, session, (one) => one.origin?.label === entry.name)
          assert.strictEqual(moved.cwd, join(home, "data", "schedules", "created"))
          assert.strictEqual(moved.origin?.href, "/p/schedules/s/evening-list")
        }),
      ),
    60_000,
  )

  it("gives its author tools that only read", () => {
    for (const name of AUTHOR_TOOLS) {
      const tool: { readonly writes?: boolean; readonly fullName: string } =
        SchedulesPlugin.tools[name]
      assert.notStrictEqual(tool.writes, true)
      assert.include(authorInstructions(), tool.fullName)
    }
  })
})
