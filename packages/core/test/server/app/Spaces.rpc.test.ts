import {
  type ActionDef,
  type CatalogSnapshot,
  literal,
  ME_GRANT,
  type Space,
  type SpaceFollow,
  type SpaceView,
  subjectKey,
  type Workspace,
} from "@daive/sdk/contracts"
import type { ActionKind, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream, SubscriptionRef } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"

vi.setConfig({ testTimeout: 20_000 })

interface Issue {
  readonly id: string
  readonly project: string | null
  readonly stage: string
  readonly who: string
  readonly request?: string
}
interface Request {
  readonly id: string
  readonly stage: string
  readonly who: string
}

const KIND = {
  plural: literal("Things"),
  trust: "team",
  fields: {},
  values: () => ({}),
  workspaceFor: (_: unknown, workspaces: ReadonlyArray<Workspace>) => {
    const [only] = workspaces
    return only === undefined
      ? { _tag: "Nowhere" as const, reason: literal("None.") }
      : { _tag: "Found" as const, workspace: only.id }
  },
} as const

const stage = (id: string) => ({
  id,
  label: literal(id),
  tone: "neutral" as const,
  rule: literal(id),
})

/** An issue of a tracker, gathered by project, which names the request that does it. */
const issueKind: TargetKind<Issue> = {
  ...KIND,
  kind: "issue",
  label: literal("Issue"),
  stages: [stage("todo"), stage("review")],
  identify: ({ id }) => ({
    id,
    label: id,
    title: `Issue ${id}`,
    url: null,
    href: `/issues/${id}`,
    name: id,
  }),
  stagesOf: (one) => [one.stage],
  whoOf: (one) => one.who,
  groups: {
    label: literal("Project"),
    plural: literal("Projects"),
    offered: Stream.concat(Stream.make([{ id: "exports", label: "Exports" }]), Stream.never),
    of: (one) => (one.project === null ? [] : [one.project]),
  },
  links: (one) =>
    one.request === undefined
      ? []
      : [
          {
            relation: "probe.request",
            to: { ref: { kind: "probe.request", id: one.request } },
            certainty: "certain",
          },
        ],
  resolve: (id) => Effect.succeed({ id, project: "exports", stage: "todo", who: "ada" }),
  parse: (text) => Effect.succeed(/^E-\d+$/.test(text) ? { kind: "probe.issue", id: text } : null),
}

const def = (description: string): ActionDef => ({
  name: "specify",
  label: literal("Specify"),
  description: literal(description),
  inputs: [
    {
      name: "note",
      type: "string",
      label: literal("Note"),
      help: literal("Say."),
      required: false,
    },
  ],
  outputs: [],
  bindings: [{ kind: "probe.issue" }],
  effects: "read",
  issues: [],
})

/** What the test holds of the outside: what each kind publishes, and what it was asked to read. */
const world = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-spaces-" })
  yield* (yield* coreClient).AddWorkspace({ path: folder })
  const issues = yield* SubscriptionRef.make<ReadonlyArray<Issue>>([
    { id: "E-1", project: "exports", stage: "todo", who: "ada", request: "r1" },
    { id: "E-2", project: "exports", stage: "todo", who: "bob" },
    { id: "E-3", project: null, stage: "todo", who: "ada" },
  ])
  const requests = yield* SubscriptionRef.make<ReadonlyArray<Request>>([])
  const asked: Array<unknown> = []
  const definition = yield* SubscriptionRef.make(def("Writes the issue."))
  const catalog = yield* Catalog
  yield* catalog.registerTargetKind("probe", issueKind)
  yield* catalog.registerTargetKind("probe", {
    ...KIND,
    kind: "request",
    label: literal("Request"),
    stages: [stage("draft"), stage("ready")],
    identify: ({ id }) => ({ id, label: id, title: id, url: null, href: null, name: id }),
    stagesOf: (one) => [one.stage],
    whoOf: (one) => one.who,
    resolve: (id) => Effect.succeed({ id, stage: "draft", who: "bob" }),
    // As a forge does: it publishes a colleague's request once a space asks for it.
    follow: ({ groups, targets }) =>
      Effect.sync(() => asked.push({ groups, targets })).pipe(
        Effect.andThen(
          SubscriptionRef.update(requests, (held) => [
            ...held,
            ...targets
              .filter(({ id }) => !held.some((one) => one.id === id))
              .map(({ id }) => ({ id, stage: "draft", who: "bob" })),
          ]),
        ),
      ),
  } satisfies TargetKind<Request>)
  yield* catalog.publish("probe", "issue", SubscriptionRef.changes(issues))
  yield* catalog.publish("probe", "request", SubscriptionRef.changes(requests))
  yield* catalog.registerActionKind("probe", {
    kind: "probe",
    label: literal("Probe"),
    definitions: Stream.map(SubscriptionRef.changes(definition), (one) => [one]),
    start: () => Effect.void,
  } satisfies ActionKind)
  return { issues, requests, asked, definition }
})

const FOLLOWS: ReadonlyArray<SpaceFollow> = [
  { _tag: "Group", kind: "probe.issue", group: "exports", label: "Exports", only: "all" },
]

const SUBJECT = { kind: "probe", name: "specify" } as const

const made = (follows = FOLLOWS) =>
  Effect.flatMap(coreClient, (client) =>
    client.SaveSpace({
      id: null,
      draft: { name: " Exports ", note: "CSV first.", follows, workspace: null },
    }),
  )

/** The view of the space once `when` holds. */
const viewWhen = (id: string, when: (view: SpaceView) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchSpace({ id }), when))

const digestNow = (when: (digest: string) => boolean = () => true) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const digestOf = (snapshot: CatalogSnapshot) =>
      snapshot.launchables.find((one) => subjectKey(one.subject) === subjectKey(SUBJECT))?.digest
    const snapshot = yield* first(client.WatchCatalog(), (it) => {
      const digest = digestOf(it)
      return digest !== undefined && when(digest)
    })
    return digestOf(snapshot) ?? ""
  })

const spaceNow = (id: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchSpaces(), (spaces) =>
      spaces.some(({ space }) => space.id === id),
    )
    return all.find(({ space }) => space.id === id)?.space as Space
  })

let turns = 0
/** Sends `text` to the session `id`; what the last tool call of its turn answered. */
const said = (id: string, text: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    turns += 1
    const wanted = turns
    yield* client.SendToSession({ id, text })
    let finished = 0
    const entries = yield* client.WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === wanted),
      Stream.runCollect,
    )
    const last = [...entries]
      .flatMap(({ event }) => (event._tag === "ToolResult" ? [event] : []))
      .at(-1)
    return last === undefined ? yield* Effect.die("no tool result") : last
  })

const launchCall = (target: string, inputs: Record<string, unknown> = {}) =>
  `call core_launch ${JSON.stringify({ action: "probe:specify", targets: [target], inputs, why: "It is next." })}`

const app = <A, E, R>(test: Effect.Effect<A, E, R>) =>
  Effect.suspend(() => {
    turns = 0
    return test
  }).pipe(Effect.provide(TestApp()), Effect.scoped, Effect.provide(NodeServices.layer))

describe("my spaces", () => {
  it.live("hold a project's issues and the requests linked to them, a colleague's too", () =>
    app(
      Effect.gen(function* () {
        const { issues, requests, asked } = yield* world
        const client = yield* coreClient
        const space = yield* made()
        assert.strictEqual(space.name, "Exports")
        const view = yield* viewWhen(space.id, (one) => one.total === 3)
        assert.deepStrictEqual(
          view.targets.map(({ target, followed }) => [target.label, target.who, followed]),
          [
            ["E-1", "ada", true],
            ["E-2", "bob", true],
            ["r1", "bob", false],
          ],
        )
        // Nobody published the request: its kind was asked to read it.
        assert.deepStrictEqual(asked.at(-1), { groups: [], targets: [{ id: "r1", label: null }] })
        // What it held when I made it is no news.
        assert.deepStrictEqual(view.news, [])

        // A colleague's request moves: news here, though its plugin tells nothing.
        yield* SubscriptionRef.set(requests, [{ id: "r1", stage: "ready", who: "bob" }])
        const moved = yield* viewWhen(space.id, (one) => one.news.length > 0)
        assert.deepStrictEqual(
          moved.news.map((one) => [one.name, one.target?.ref.label, one.stage]),
          [["core.space.moved", "r1", "ready"]],
        )

        // An issue leaves the project: its request goes with it.
        yield* SubscriptionRef.update(issues, (all) =>
          all.map((one) => (one.id === "E-1" ? { ...one, project: null } : one)),
        )
        yield* viewWhen(space.id, (one) => one.total === 1)

        // Put aside, it asks nobody for anything.
        yield* client.ParkSpace({ id: space.id, parked: true })
        yield* first(client.WatchSpaces(), (all) => all.every((one) => one.targets === 0))
        assert.deepStrictEqual(asked.at(-1), { groups: [], targets: [] })

        yield* client.RemoveSpace({ id: space.id })
        yield* first(client.WatchSpaces(), (all) => all.length === 0)
        const refused = yield* Effect.flip(client.ParkSpace({ id: space.id, parked: false }))
        assert.strictEqual(
          refused._tag === "Refused" ? keyOf(refused.message) : null,
          "core.spaces.refused.unknown",
        )
      }),
    ),
  )

  it.live("refuse a space without a name", () =>
    app(
      Effect.gen(function* () {
        const client = yield* coreClient
        const refused = yield* Effect.flip(
          client.SaveSpace({
            id: null,
            draft: { name: "  ", note: "", follows: [], workspace: null },
          }),
        )
        assert.strictEqual(
          refused._tag === "Refused" ? keyOf(refused.message) : null,
          "core.spaces.refused.name",
        )
      }),
    ),
  )
})

describe("Buddy", () => {
  it.live("reads its space, and asks before it launches", () =>
    app(
      Effect.gen(function* () {
        yield* world
        const client = yield* coreClient
        const space = yield* made()
        yield* viewWhen(space.id, (one) => one.total === 3)
        yield* digestNow()
        const { session } = yield* client.OpenSpaceBuddy({ id: space.id })
        // One Buddy per space, until I ask for a new one.
        assert.strictEqual((yield* client.OpenSpaceBuddy({ id: space.id })).session, session)

        const read = JSON.parse((yield* said(session, "call core_space {}")).text)
        assert.strictEqual(read.space, "Exports")
        assert.deepStrictEqual(
          read.targets.map((one: { target: string; who: string; linkedTo?: unknown }) => [
            one.target,
            one.who,
            one.linkedTo ?? null,
          ]),
          [
            ["E-1", "ada", null],
            ["E-2", "bob", null],
            ["r1", "bob", ["E-1"]],
          ],
        )

        yield* client.SendToSession({ id: session, text: launchCall("E-2") })
        const waiting = yield* first((yield* HeldSessions).changes, (all) =>
          all.some((one) => one.id === session && one.pending.length > 0),
        )
        const [card] = waiting.find((one) => one.id === session)?.pending ?? []
        assert.strictEqual(card?.launch?.subject.name, "specify")
      }),
    ),
  )

  it.live("launches alone what I let it, as I saw it, within its day", () =>
    app(
      Effect.gen(function* () {
        const { definition } = yield* world
        const client = yield* coreClient
        const space = yield* made()
        yield* viewWhen(space.id, (one) => one.total === 3)
        const digest = yield* digestNow()
        // Seen as it was: another digest is refused.
        const stale = yield* Effect.flip(
          client.LetSpaceAlone({ id: space.id, subject: SUBJECT, digest: "another" }),
        )
        assert.strictEqual(
          stale._tag === "Refused" ? keyOf(stale.message) : null,
          "core.spaces.refused.changed",
        )
        yield* client.LetSpaceAlone({ id: space.id, subject: SUBJECT, digest })
        yield* client.SetSpaceBuddy({ id: space.id, awake: false, alonePerDay: 1 })
        const { session } = yield* client.OpenSpaceBuddy({ id: space.id })

        const answer = yield* said(session, launchCall("E-2"))
        assert.isFalse(answer.isError, answer.text)
        const view = yield* viewWhen(space.id, (one) => one.runs.length === 1)
        const [run] = view.runs
        assert.deepStrictEqual(run?.launchedBy, {
          _tag: "Session",
          session,
          toolUse: run?.launchedBy._tag === "Session" ? run.launchedBy.toolUse : null,
          by: "claude",
        })
        const kept = yield* first(client.WatchRun({ id: run?.id ?? "" }))
        assert.strictEqual(kept.grant.behind, "rule")
        assert.isFalse(kept.grant.gesture)

        /** The next launch waits for me: its card shows. */
        const asks = Effect.gen(function* () {
          turns += 1
          yield* client.SendToSession({ id: session, text: launchCall("E-1") })
          const all = yield* first((yield* HeldSessions).changes, (all) =>
            all.some((one) => one.id === session && one.pending.length > 0),
          )
          const card = all.find((one) => one.id === session)?.pending[0]
          assert.isDefined(card?.launch)
          yield* client.AnswerLaunch({
            session,
            card: card?.id ?? "",
            answer: { _tag: "Decline", reason: "" },
          })
          yield* first((yield* HeldSessions).changes, (all) =>
            all.some((one) => one.id === session && one.status === "idle"),
          )
        })

        // Its day is over: it asks.
        yield* asks
        // Room again, but the action is no longer what I saw: it asks.
        yield* client.SetSpaceBuddy({ id: space.id, awake: false, alonePerDay: 50 })
        yield* SubscriptionRef.set(definition, def("Does something else."))
        yield* digestNow((now) => now !== digest)
        yield* asks
        assert.strictEqual((yield* spaceNow(space.id)).alone.length, 1)
      }),
    ),
  )

  it.live("asks for a target its space does not hold", () =>
    app(
      Effect.gen(function* () {
        yield* world
        const client = yield* coreClient
        const space = yield* made()
        yield* viewWhen(space.id, (one) => one.total === 3)
        yield* client.LetSpaceAlone({
          id: space.id,
          subject: SUBJECT,
          digest: yield* digestNow(),
        })
        const { session } = yield* client.OpenSpaceBuddy({ id: space.id })
        yield* client.SendToSession({ id: session, text: launchCall("E-3") })
        const all = yield* first((yield* HeldSessions).changes, (all) =>
          all.some((one) => one.id === session && one.pending.length > 0),
        )
        assert.isDefined(all.find((one) => one.id === session)?.pending[0]?.launch)
      }),
    ),
  )

  it.live("is no other session: one I open myself launches nothing alone", () =>
    app(
      Effect.gen(function* () {
        yield* world
        const client = yield* coreClient
        const space = yield* made()
        yield* viewWhen(space.id, (one) => one.total === 3)
        yield* client.LetSpaceAlone({
          id: space.id,
          subject: SUBJECT,
          digest: yield* digestNow(),
        })
        const held = yield* HeldSessions
        const [place] = yield* first(client.WatchWorkspaces())
        const { id } = yield* held.create({ cwd: place?.path ?? "", grant: ME_GRANT })
        yield* client.SendToSession({ id, text: launchCall("E-2") })
        yield* first(held.changes, (all) =>
          all.some((one) => one.id === id && one.pending.some((it) => it.launch !== undefined)),
        )
      }),
    ),
  )
})
