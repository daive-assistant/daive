import {
  draftLabelOf,
  isTextKey,
  newDraftId,
  type Refused,
  type Session,
} from "@daive/sdk/contracts"
import { DRAFT_DAIVE_FOLDER, PluginContext, Sessions } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, FileSystem, Layer, Path, type Scope, Stream } from "effect"
import {
  AgentDrafts,
  DRAFT_FILE,
  draftEntryOf,
  draftWordsOf,
} from "../src/server/application/AgentDrafts.ts"
import { AgentStore, textOf } from "../src/server/application/AgentStore.ts"
import { draftRoute } from "../src/server/domain/agent.ts"
import type { AgentDocument, AgentDraftState } from "../src/shared/index.ts"
import { pluginContextAt } from "./fixtures.ts"

describe("draftWordsOf", () => {
  it("titles a draft by its label and describes it by its description", () => {
    const file = {
      path: DRAFT_FILE,
      content: JSON.stringify({ label: " Review ", description: "Reads MRs." }),
    }
    assert.deepStrictEqual(draftWordsOf([file]), { title: "Review", detail: "Reads MRs." })
  })

  it("says nothing of a file that is empty, half written or missing", () => {
    const none = { title: null, detail: null }
    assert.deepStrictEqual(draftWordsOf([]), none)
    assert.deepStrictEqual(draftWordsOf([{ path: DRAFT_FILE, content: "{" }]), none)
    assert.deepStrictEqual(draftWordsOf([{ path: DRAFT_FILE, content: '{"label":"  "}' }]), none)
    assert.deepStrictEqual(draftWordsOf([{ path: "other.json", content: '{"label":"x"}' }]), none)
  })
})

describe("draftEntryOf", () => {
  it("reads the name the file says, an empty one when it says none", () => {
    assert.strictEqual(draftEntryOf('{"name":"review"}', "/d/agent.json", 5).name, "review")
    assert.strictEqual(draftEntryOf("{", "/d/agent.json", 5).name, "")
    assert.strictEqual(draftEntryOf('{"name":3}', "/d/agent.json", 5).name, "")
  })
})

describe("draftRoute", () => {
  it("leads to the editor of the draft", () => {
    assert.strictEqual(draftRoute("abc123"), "/p/agents/d/abc123")
  })
})

const agent: AgentDocument = {
  version: 1,
  name: "review",
  label: "Review",
  description: "Reviews the branch.",
  instructions: "Review this branch.",
  inputs: [],
  bindings: [],
}

/** The id the web gives a new draft before it is made. */
const newId = () => newDraftId(Date.now(), Math.random())

const keyOf = (refused: Refused) => (isTextKey(refused.message) ? refused.message.key : null)

/** Sessions as the drafts read them: the authors held now, and where they were moved. */
const fakeSessions = () => {
  let held: ReadonlyArray<Session> = []
  const moved: Array<{ readonly id: string; readonly cwd: string; readonly label?: string }> = []
  const notUsed = Effect.die("not used by the drafts")
  const service = Sessions.of({
    list: Effect.sync(() => held),
    changes: Stream.empty,
    get: () => notUsed,
    create: () => notUsed,
    send: () => notUsed,
    watch: () => Stream.empty,
    events: Stream.empty,
    answer: () => notUsed,
    interrupt: () => notUsed,
    remove: () => notUsed,
    past: () => notUsed,
    resume: () => notUsed,
    drafts: () => Stream.empty,
    slashCommands: () => Stream.make(null),
    setOptions: () => notUsed,
    editQueued: () => notUsed,
    removeQueued: () => notUsed,
    close: () => notUsed,
    result: () => notUsed,
    relocate: (id, cwd, origin) =>
      Effect.sync(() => {
        moved.push({ id, cwd, ...(origin?.label === undefined ? {} : { label: origin.label }) })
        return held.find((one) => one.id === id) as Session
      }),
  })
  return {
    service,
    moved,
    hold: (sessions: ReadonlyArray<Session>) => {
      held = sessions
    },
  }
}

/** An author's session about `label`, as far as the drafts read one. */
const authorAbout = (id: string, label: string, status: Session["status"]) =>
  ({ id, status, origin: { plugin: "agents", kind: "author", label } }) as unknown as Session

/** The drafts and the store, on a temporary home: drafts in its data, agents in its project. */
const withDrafts = <A, E>(
  body: (
    folders: { readonly data: string; readonly agents: string },
    sessions: ReturnType<typeof fakeSessions>,
  ) => Effect.Effect<A, E, AgentDrafts | AgentStore | FileSystem.FileSystem | Scope.Scope>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "daive-agent-drafts-" })
    const context = pluginContextAt(root)
    yield* fs.makeDirectory(context.dataDirectory, { recursive: true })
    yield* fs.makeDirectory(path.dirname(context.authoredDirectory), { recursive: true })
    const sessions = fakeSessions()
    const layer = AgentDrafts.layer.pipe(
      Layer.provideMerge(AgentStore.layer),
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(PluginContext, context),
          Layer.succeed(Sessions, sessions.service),
        ),
      ),
    )
    return yield* body(
      { data: context.dataDirectory, agents: context.authoredDirectory },
      sessions,
    ).pipe(Effect.provide(layer))
  }).pipe(Effect.provide(NodeServices.layer))

describe("the drafts of new agents", () => {
  it.live(
    "keeps a draft in the plugin's data, follows it, and saves it among the project's agents",
    () =>
      withDrafts(({ data, agents }, sessions) =>
        Effect.gen(function* () {
          const drafts = yield* AgentDrafts
          const store = yield* AgentStore
          const fs = yield* FileSystem.FileSystem
          const { id } = yield* drafts.create({
            id: newId(),
            document: { ...agent, name: "", label: "" },
            origin: "template:review",
          })
          assert.isTrue(yield* fs.exists(`${data}/drafts/${id}/${DRAFT_FILE}`))
          assert.isFalse(yield* fs.exists(agents))
          assert.deepStrictEqual(
            (yield* drafts.drafts.list).map((one) => [one.id, one.origin]),
            [[id, "template:review"]],
          )

          // Followed: its file as an entry, then `Gone` once saved.
          const seen: Array<AgentDraftState> = []
          const following = yield* drafts.watch(id).pipe(
            Stream.runForEach((state) => Effect.sync(() => void seen.push(state))),
            Effect.forkScoped,
          )
          while (seen.length === 0) yield* Effect.sleep("10 millis")
          const first = seen[0]
          assert.strictEqual(first?._tag === "Draft" ? first.entry.name : null, "")

          // The editor writes it; a stale base is refused.
          const before = yield* drafts.entry(id)
          const written = yield* drafts.write(id, agent, before.digest)
          assert.strictEqual(written.name, "review")
          const stale = yield* Effect.flip(drafts.write(id, agent, before.digest))
          assert.strictEqual(keyOf(stale), "core.draft.changed")

          // An author at work in it holds the save; once idle, it follows the agent.
          sessions.hold([authorAbout("s1", draftLabelOf(id), "running")])
          const busy = yield* Effect.flip(drafts.promote(id, agent))
          assert.strictEqual(keyOf(busy), "core.draft.authorBusy")
          sessions.hold([authorAbout("s1", draftLabelOf(id), "idle")])
          const saved = yield* drafts.promote(id, agent)
          assert.strictEqual(saved.file, `${agents}/review.json`)
          assert.strictEqual(yield* fs.readFileString(`${agents}/review.json`), textOf(agent))
          assert.deepStrictEqual(
            (yield* store.current).map((one) => one.name),
            ["review"],
          )
          assert.deepStrictEqual(sessions.moved, [{ id: "s1", cwd: agents, label: "review" }])
          assert.isFalse(yield* fs.exists(`${data}/drafts/${id}`))
          // Nothing of Daive's own reaches the project.
          assert.deepStrictEqual(yield* fs.readDirectory(agents), ["review.json"])
          assert.isFalse(yield* fs.exists(`${agents}/${DRAFT_DAIVE_FOLDER}`))

          yield* Fiber.join(following).pipe(Effect.timeout("5 seconds"))
          assert.deepStrictEqual(seen.at(-1), { _tag: "Gone", savedAs: "review" })
          assert.deepStrictEqual(yield* drafts.drafts.list, [])
        }),
      ),
  )

  it.live("refuses to save a draft whose agent has problems, and keeps it", () =>
    withDrafts(({ data, agents }) =>
      Effect.gen(function* () {
        const drafts = yield* AgentDrafts
        const fs = yield* FileSystem.FileSystem
        const { id } = yield* drafts.create({ id: newId(), document: agent, origin: null })
        const refused = yield* Effect.flip(drafts.promote(id, { ...agent, name: "Bad Name" }))
        assert.strictEqual(keyOf(refused), "agents.refused.invalid")
        assert.isTrue(yield* fs.exists(`${data}/drafts/${id}/${DRAFT_FILE}`))
        assert.isFalse(yield* fs.exists(agents))
      }),
    ),
  )

  it.live("throws a draft away", () =>
    withDrafts(() =>
      Effect.gen(function* () {
        const drafts = yield* AgentDrafts
        const { id } = yield* drafts.create({ id: newId(), document: agent, origin: null })
        yield* drafts.discard(id)
        assert.deepStrictEqual(yield* drafts.drafts.list, [])
        const gone = yield* drafts.watch(id).pipe(Stream.runCollect)
        assert.deepStrictEqual([...gone], [{ _tag: "Gone", savedAs: null }])
        const unknown = yield* Effect.flip(drafts.entry(id))
        assert.strictEqual(keyOf(unknown), "core.draft.unknown")
      }),
    ),
  )

  it.live("makes a draft once, however often and however fast it is asked", () =>
    withDrafts(({ data }) =>
      Effect.gen(function* () {
        const drafts = yield* AgentDrafts
        const fs = yield* FileSystem.FileSystem
        const id = newId()
        const typed = { ...agent, label: "Review it" }
        // My first keystroke and the next one at once: one draft, which holds one of them whole.
        const both = yield* Effect.all(
          [agent, typed].map((document) => drafts.create({ id, document, origin: null })),
          { concurrency: "unbounded" },
        )
        assert.deepStrictEqual(yield* fs.readDirectory(`${data}/drafts`), [id])
        const digest = (yield* drafts.entry(id)).digest
        assert.deepStrictEqual(
          both.map((one) => [one.id, one.entry.digest]),
          [
            [id, digest],
            [id, digest],
          ],
        )

        // Claude wrote in it since: asked again (an answer lost), it is given as it is.
        const claudes = { ...agent, description: "Claude wrote this." }
        const now = yield* drafts.write(id, claudes, digest)
        const again = yield* drafts.create({ id, document: typed, origin: null })
        assert.deepStrictEqual(
          [again.entry.digest, again.entry.document?.description],
          [now.digest, "Claude wrote this."],
        )

        // Thrown away, it does not come back; a path is no id.
        yield* drafts.discard(id)
        for (const bad of [id, "../../x"]) {
          const refused = yield* Effect.flip(
            drafts.create({ id: bad, document: agent, origin: null }),
          )
          assert.strictEqual(keyOf(refused), "core.draft.unknown")
        }
        assert.deepStrictEqual(yield* fs.readDirectory(`${data}/drafts`), [])
      }),
    ),
  )
})
