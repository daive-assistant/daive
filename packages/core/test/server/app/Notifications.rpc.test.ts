import {
  Allow,
  DEFAULT_PREFERENCES,
  dataSourceId,
  ME_GRANT,
  type Notification,
  noticeKey,
  type Session,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { sessionNoticeKey } from "../../../src/server/notifications/index.ts"
import {
  coreClient,
  HeldSessions,
  pluginClient,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
import { Tally } from "../../fixtures/plugins/tally/src/shared/plugin.ts"
import {
  conversation as conversationOf,
  eventually,
  FIXTURE_PLUGINS,
  first,
  keyOf,
  TALLY,
} from "../../helpers.ts"

/** A folder that exists and that git knows, for sessions to work in. */
const FOLDER = FIXTURE_PLUGINS

const TICKS = dataSourceId("tally", "ticks", "all")

/** The cue Claude holds on once the person allowed what it asked. */
const HELD = "held"

/** Asks a permission; allowed, it works until the cue, then says it is done. */
const HOLDS = conversation("holds", {
  turns: [
    [
      step.askPermission({
        tool: "Bash",
        input: { command: "pnpm test" },
        allowed: [step.waitCue({ name: HELD }), step.say("Done.")],
        denied: [step.say("Nothing ran.")],
      }),
    ],
  ],
})

/** Its turn stops on an error. */
const FAILS = conversation("fails", { turns: [[step.fail("The model is overloaded.")]] })

/** The notifications kept, as a page reads them now. */
const kept = Effect.flatMap(coreClient, (client) => first(client.WatchNotifications()))

/** The notifications kept once `when` holds of them. */
const keptWhen = (when: (all: ReadonlyArray<Notification>) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchNotifications(), when))

/** The notice about the session `id` once `when` holds of it. */
const noticeOf = (id: string, when: (notice: Notification) => boolean = () => true) =>
  Effect.gen(function* () {
    const about = (one: Notification) =>
      one.source === "core" && one.key === sessionNoticeKey(id) && when(one)
    const found = (yield* keptWhen((all) => all.some(about))).find(about)
    if (found === undefined) return yield* Effect.die("No notice about the session.")
    return found
  })

/** The session `id` once it waits on a request; that request. */
const waitingOn = (id: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && one.pending.length > 0),
    )
    const [request] = all.find((one) => one.id === id)?.pending ?? []
    if (request === undefined) return yield* Effect.die("The session asks nothing.")
    return request
  })

/** Sets what I am told to `chosen`, over the defaults. */
const choose = (chosen: Partial<typeof DEFAULT_PREFERENCES.notifications>) =>
  Effect.flatMap(coreClient, (client) =>
    client.SetPreferences({
      patch: { notifications: { ...DEFAULT_PREFERENCES.notifications, ...chosen } },
    }),
  )

layer(TestApp({ plugins: [TALLY], conversations: [HOLDS, FAILS] }), {
  excludeTestServices: true,
})("notifications over WebSocket", (it) => {
  describe("the kinds of notice", () => {
    it.effect(
      "are the core's, about its sessions and its runs, and those each plugin declared",
      () =>
        Effect.gen(function* () {
          const kinds = yield* first((yield* coreClient).WatchNoticeKinds())
          assert.deepStrictEqual(
            kinds.map(({ source, kind, level, defaultOn }) => ({ source, kind, level, defaultOn })),
            [
              { source: "core", kind: "session.waiting", level: "attention", defaultOn: undefined },
              { source: "core", kind: "session.finished", level: "success", defaultOn: undefined },
              { source: "core", kind: "session.failed", level: "error", defaultOn: undefined },
              {
                source: "core",
                kind: "session.overslept",
                level: "attention",
                defaultOn: undefined,
              },
              { source: "core", kind: "run.waiting", level: "attention", defaultOn: undefined },
              { source: "core", kind: "run.succeeded", level: "success", defaultOn: undefined },
              { source: "core", kind: "run.failed", level: "error", defaultOn: undefined },
              { source: "core", kind: "run.interrupted", level: "attention", defaultOn: undefined },
              { source: "core", kind: "quota.reached", level: "info", defaultOn: undefined },
              {
                source: "core",
                kind: "automation.changed",
                level: "attention",
                defaultOn: undefined,
              },
              {
                source: "core",
                kind: "automation.dryRuns",
                level: "attention",
                defaultOn: undefined,
              },
              {
                source: "core",
                kind: "automation.fellBack",
                level: "attention",
                defaultOn: undefined,
              },
              { source: "tally", kind: "added", level: "info", defaultOn: undefined },
              { source: "tally", kind: "digest", level: "info", defaultOn: false },
            ],
          )
          assert.strictEqual(keyOf(kinds.at(-2)?.label), "tally.tickAddedLabel")
        }),
    )
  })

  describe("what a plugin tells the person", () => {
    it.effect("is sent under its own id, of a kind it declared, and reaches every page", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient(Tally)
        const sent = yield* tally.Notify({ kind: "added", title: "One" })
        assert.strictEqual(sent.source, "tally")
        assert.strictEqual(sent.level, "info")
        assert.isNull(sent.readAt)
        const [latest] = yield* keptWhen((all) => all.some((one) => one.id === sent.id))
        assert.deepStrictEqual(latest, sent)

        // A kind it did not declare, the core's among them, is refused.
        const unknown = yield* Effect.flip(tally.Notify({ kind: "nope", title: "?" }))
        assert.strictEqual(keyOf(unknown), "core.notifications.undeclaredKind")
        const notItsOwn = yield* Effect.flip(tally.Notify({ kind: "session.waiting", title: "?" }))
        assert.strictEqual(keyOf(notItsOwn), "core.notifications.undeclaredKind")
      }),
    )

    it.effect("comes with what its data source read: a new row, told once, about that row", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient(Tally)
        yield* first(client.WatchDataSources(), (all) =>
          all.some((one) => one.id === TICKS && one.readAt !== null),
        )
        const count = yield* tally.Bump()
        yield* client.RefreshDataSource({ id: TICKS })
        yield* client.RefreshDataSource({ id: TICKS })
        const about = (yield* kept).filter((one) => one.key === `tick:${count}`)
        assert.strictEqual(about.length, 1)
        assert.deepStrictEqual(about[0]?.entity, { kind: "tally.tick", id: String(count) })
        assert.strictEqual(about[0]?.href, "/p/tally")
      }),
    )
  })

  describe("the notifications kept", () => {
    it.effect("are read one by one, by the page I look at, or all at once", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient(Tally)
        const one = yield* tally.Notify({ kind: "added", title: "Read me" })
        const other = yield* tally.Notify({ kind: "added", title: "Not yet" })
        yield* tally.Bump()
        yield* client.RefreshDataSource({ id: TICKS })
        const readOf = (id: string) =>
          Effect.map(kept, (all) => all.find((found) => found.id === id)?.readAt ?? null)

        yield* client.MarkNotificationsRead({ ids: [one.id] })
        assert.isNotNull(yield* readOf(one.id))
        assert.isNull(yield* readOf(other.id))

        // The page of the plugin, whatever its query: what leads there is read, nothing else.
        const onPage = (all: ReadonlyArray<Notification>) =>
          all.filter((found) => found.href === "/p/tally")
        assert.isTrue(onPage(yield* kept).some((found) => found.readAt === null))
        yield* client.MarkNotificationsRead({ href: "/p/tally?tab=ticks" })
        assert.isTrue(onPage(yield* kept).every((found) => found.readAt !== null))
        assert.isNull(yield* readOf(other.id))

        yield* client.MarkNotificationsRead({})
        assert.isTrue((yield* kept).every((found) => found.readAt !== null))
      }),
    )

    it.effect("are forgotten one by one, or all at once", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient(Tally)
        const one = yield* tally.Notify({ kind: "added", title: "Forget me" })
        const other = yield* tally.Notify({ kind: "added", title: "Keep me" })
        yield* client.DismissNotifications({ ids: [one.id] })
        const left = (yield* kept).map((found) => found.id)
        assert.notInclude(left, one.id)
        assert.include(left, other.id)
        yield* client.DismissNotifications({})
        assert.deepStrictEqual(yield* kept, [])
      }),
    )
  })

  describe("a kind I turned off", () => {
    it.effect("is neither kept nor shown, until I turn it on again", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient(Tally)
        yield* choose({ muted: [noticeKey("tally", "added")] })
        // Its plugin is answered as if it were sent.
        const muted = yield* tally.Notify({ kind: "added", title: "Muted" })
        assert.strictEqual(muted.kind, "added")
        yield* choose({})
        const shown = yield* tally.Notify({ kind: "added", title: "Shown" })
        const ids = (yield* keptWhen((all) => all.some((one) => one.id === shown.id))).map(
          (one) => one.id,
        )
        assert.notInclude(ids, muted.id)
      }),
    )

    it.effect("is the notice of an event too: the event is recorded, nothing is told", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient(Tally)
        yield* first(client.WatchDataSources(), (all) =>
          all.some((one) => one.id === TICKS && one.readAt !== null),
        )
        yield* choose({ muted: [noticeKey("tally", "added")] })
        const count = yield* tally.Bump()
        yield* client.RefreshDataSource({ id: TICKS })
        const recorded = yield* eventually(tally.History({ id: count }), (events) =>
          events.some((one) => one.name === "tally.tick.added"),
        )
        assert.isTrue(recorded.some((one) => one.name === "tally.tick.added"))
        assert.isFalse((yield* kept).some((one) => one.key === `tick:${count}`))
        yield* choose({})
      }),
    )

    it.effect("is one that is off by default, shown only once I turned it on", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient(Tally)
        const off = yield* tally.Notify({ kind: "digest", title: "Unasked" })
        yield* choose({ unmuted: [noticeKey("tally", "digest")] })
        const on = yield* tally.Notify({ kind: "digest", title: "Asked" })
        const ids = (yield* keptWhen((all) => all.some((one) => one.id === on.id))).map(
          (one) => one.id,
        )
        assert.notInclude(ids, off.id)
        yield* choose({})
      }),
    )
  })

  describe("what happens to a session", () => {
    it.effect("is told when it waits for me, on the card of what it asks", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: FOLDER,
          title: "Lint",
        })
        yield* client.SendToSession({ id, text: "ask pnpm lint" })
        const request = yield* waitingOn(id)
        const notice = yield* noticeOf(id)
        assert.strictEqual(notice.kind, "session.waiting")
        assert.strictEqual(notice.level, "attention")
        assert.deepStrictEqual(notice.title, { literal: "Lint" })
        assert.deepStrictEqual(notice.body, {
          key: "core.sessions.waitingApproval",
          params: { tool: "Bash" },
        })
        assert.strictEqual(notice.href, `/sessions/${id}?request=${encodeURIComponent(request.id)}`)
        assert.isNull(notice.readAt)

        // Once its turn ended, the one notice about it says so, and leads to its page.
        yield* client.AnswerPermission({ id, requestId: request.id, decision: new Allow() })
        const finished = yield* noticeOf(id, (one) => one.kind === "session.finished")
        assert.strictEqual(finished.level, "success")
        assert.strictEqual(keyOf(finished.body), "core.sessions.finished")
        assert.strictEqual(finished.href, `/sessions/${id}`)
        assert.isNull(finished.readAt)
        const about = (yield* kept).filter((one) => one.key === sessionNoticeKey(id))
        assert.strictEqual(about.length, 1)
      }),
    )

    it.effect("is read once it no longer waits for me, and told again when it ends", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const hub = yield* Scripted
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id, text: "/conversation holds" })
        const request = yield* waitingOn(id)
        assert.isNull((yield* noticeOf(id, (one) => one.kind === "session.waiting")).readAt)

        // Answered: it works on, and the notice that it waited is read without my reading it.
        yield* client.AnswerPermission({ id, requestId: request.id, decision: new Allow() })
        const read = yield* noticeOf(id, (one) => one.readAt !== null)
        assert.strictEqual(read.kind, "session.waiting")

        yield* eventually(hub.happen(HELD), (released) => released > 0)
        const finished = yield* noticeOf(id, (one) => one.kind === "session.finished")
        assert.isNull(finished.readAt)
      }),
    )

    it.effect("is told when its turn fails", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id, text: "/conversation fails" })
        const notice = yield* noticeOf(id)
        assert.strictEqual(notice.kind, "session.failed")
        assert.strictEqual(notice.level, "error")
        assert.strictEqual(keyOf(notice.body), "core.sessions.failed")
      }),
    )

    it.effect("is told to nobody for a silent session, nor for a kind I muted", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const sessions = yield* HeldSessions
        yield* choose({ muted: [noticeKey("core", "session.finished")] })
        const silent = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER, silent: true })
        yield* client.SendToSession({ id: silent.id, text: "quiet" })
        yield* conversationOf(client.WatchSession({ id: silent.id }))
        const muted = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id: muted.id, text: "muted" })
        yield* conversationOf(client.WatchSession({ id: muted.id }))

        // A session that is told, after them: by then theirs would have been kept.
        const told = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id: told.id, text: "/conversation fails" })
        yield* noticeOf(told.id, (one) => one.kind === "session.failed")
        const keys = (yield* kept).map((one) => one.key)
        assert.notInclude(keys, sessionNoticeKey(silent.id))
        assert.notInclude(keys, sessionNoticeKey(muted.id))
        yield* choose({})
      }),
    )
  })
})
