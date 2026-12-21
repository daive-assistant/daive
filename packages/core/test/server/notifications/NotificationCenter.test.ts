import { join } from "node:path"
import {
  CORE_SOURCE,
  isTextKey,
  literal,
  NewNotification,
  type NoticeKind,
  noticeKey,
  type Text,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Redacted, Stream } from "effect"
import {
  NOTIFICATIONS_FILE_NAME,
  NoticeKinds,
  NotificationCenter,
  NotificationsLive,
  QUOTA_REACHED_KIND,
  RUN_NOTICE_KIND,
  sessionNoticeKey,
  sessionNoticeKind,
} from "../../../src/server/notifications/index.ts"
import { Home, REDACTED_MARK, Redactor } from "../../../src/server/platform/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"

/** The key of a refusal's text: tests assert on keys, never on sentences. */
const keyOf = (text: Text) => (isTextKey(text) ? text.key : null)

/** The notifications of a Daive whose home is `directory`. */
const notificationsAt = (directory: string) =>
  NotificationsLive.pipe(
    Layer.provideMerge(Layer.merge(Preferences.layer, Redactor.layer)),
    Layer.provideMerge(Home.layerAt(directory)),
  )

const FORGE_KINDS: ReadonlyArray<NoticeKind> = [
  { kind: "pipelineFailed", label: literal("Pipeline failed"), help: literal("…"), level: "error" },
  {
    kind: "mentioned",
    label: literal("Mentioned"),
    help: literal("…"),
    level: "info",
    defaultOn: false,
  },
]

const failed = (patch: Partial<NewNotification> = {}) =>
  new NewNotification({
    kind: "pipelineFailed",
    title: literal("team/api!42"),
    href: "/p/forge/merge-requests/42",
    key: "mr:42",
    entity: { kind: "forge.merge_request", id: "42" },
    ...patch,
  })

/** Runs `body` with the notifications of `directory`, the kinds of `forge` declared. */
const withCenter = <A, E>(
  directory: string,
  body: Effect.Effect<A, E, NotificationCenter | NoticeKinds | Preferences | Redactor>,
) =>
  Effect.gen(function* () {
    yield* (yield* NoticeKinds).declare("forge", FORGE_KINDS)
    return yield* body
  }).pipe(Effect.scoped, Effect.provide(notificationsAt(directory)))

const kept = Effect.flatMap(NotificationCenter, (center) =>
  center.changes.pipe(
    Stream.take(1),
    Stream.runCollect,
    Effect.map((all) => [...all][0] ?? []),
  ),
)

describe("NotificationCenter", () => {
  it.live("lists the core's session and run kinds beside a plugin's", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-notices-" })
      yield* withCenter(
        directory,
        Effect.gen(function* () {
          const [listed] = yield* (yield* NoticeKinds).changes.pipe(
            Stream.take(1),
            Stream.runCollect,
          )
          assert.deepStrictEqual(
            listed?.map((info) => `${info.source}/${info.kind}`),
            [
              `${CORE_SOURCE}/${sessionNoticeKind("waiting")}`,
              `${CORE_SOURCE}/${sessionNoticeKind("finished")}`,
              `${CORE_SOURCE}/${sessionNoticeKind("failed")}`,
              `${CORE_SOURCE}/${sessionNoticeKind("overslept")}`,
              ...Object.values(RUN_NOTICE_KIND).map((kind) => `${CORE_SOURCE}/${kind}`),
              `${CORE_SOURCE}/${QUOTA_REACHED_KIND}`,
              `${CORE_SOURCE}/automation.changed`,
              `${CORE_SOURCE}/automation.dryRuns`,
              `${CORE_SOURCE}/automation.fellBack`,
              "forge/pipelineFailed",
              "forge/mentioned",
            ],
          )
          const twice = yield* Effect.exit(
            Effect.scoped((yield* NoticeKinds).declare("forge", FORGE_KINDS)),
          )
          assert.isTrue(Exit.isFailure(twice))
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("keeps one notification per thing, at its kind's level, across a restart", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-notices-" })

      yield* withCenter(
        directory,
        Effect.gen(function* () {
          const center = yield* NotificationCenter
          const first = yield* center.notify("forge", failed())
          assert.strictEqual(first.level, "error")
          assert.deepStrictEqual(first.entity, { kind: "forge.merge_request", id: "42" })
          const second = yield* center.notify("forge", failed({ level: "attention" }))
          yield* center.notify(CORE_SOURCE, {
            kind: sessionNoticeKind("waiting"),
            title: literal("Echo"),
            href: "/sessions/s1?request=r1",
            key: sessionNoticeKey("s1"),
          })
          const now = yield* kept
          assert.strictEqual(now.length, 2)
          assert.strictEqual(now[1]?.id, second.id)
          assert.strictEqual(now[1]?.level, "attention")
        }),
      )

      const raw = JSON.parse(yield* fs.readFileString(join(directory, NOTIFICATIONS_FILE_NAME)))
      assert.strictEqual(raw.version, 1)
      assert.strictEqual(raw.notifications.length, 2)

      yield* withCenter(
        directory,
        Effect.gen(function* () {
          const now = yield* kept
          assert.deepStrictEqual(
            now.map((one) => one.kind),
            [sessionNoticeKind("waiting"), "pipelineFailed"],
          )
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("refuses an undeclared kind, and keeps none of a kind turned off", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-notices-" })

      yield* withCenter(
        directory,
        Effect.gen(function* () {
          const center = yield* NotificationCenter
          const refused = yield* Effect.flip(center.notify("forge", failed({ kind: "unknown" })))
          assert.strictEqual(keyOf(refused.message), "core.notifications.undeclaredKind")
          // Another source's kind is not this one's.
          const foreign = yield* Effect.flip(center.notify("other", failed()))
          assert.strictEqual(keyOf(foreign.message), "core.notifications.undeclaredKind")

          const preferences = yield* Preferences
          const { notifications } = yield* preferences.get
          yield* preferences.set({
            notifications: { ...notifications, muted: [noticeKey("forge", "pipelineFailed")] },
          })
          const muted = yield* center.notify("forge", failed())
          assert.strictEqual(muted.kind, "pipelineFailed")
          // Off by default until turned on.
          yield* center.notify("forge", failed({ kind: "mentioned", key: "m:1" }))
          assert.strictEqual((yield* kept).length, 0)

          yield* preferences.set({
            notifications: { ...notifications, unmuted: [noticeKey("forge", "mentioned")] },
          })
          yield* center.notify("forge", failed({ kind: "mentioned", key: "m:1" }))
          yield* center.notify("forge", failed())
          assert.deepStrictEqual(
            (yield* kept).map((one) => one.kind),
            ["pipelineFailed", "mentioned"],
          )
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("marks read by id, by page and when its condition ends; dismisses", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-notices-" })

      yield* withCenter(
        directory,
        Effect.gen(function* () {
          const center = yield* NotificationCenter
          const mr = yield* center.notify("forge", failed())
          const other = yield* center.notify(
            "forge",
            failed({ key: "mr:43", href: "/p/forge/merge-requests/43" }),
          )
          const waiting = yield* center.notify(CORE_SOURCE, {
            kind: sessionNoticeKind("waiting"),
            title: literal("Echo"),
            href: "/sessions/s1?request=r1",
            key: sessionNoticeKey("s1"),
          })
          const readOf = Effect.map(
            kept,
            (all) => new Map(all.map((one) => [one.id, one.readAt !== null])),
          )

          yield* center.markRead(undefined, "/p/forge/merge-requests/42?tab=threads")
          let read = yield* readOf
          assert.deepStrictEqual(
            [read.get(mr.id), read.get(other.id), read.get(waiting.id)],
            [true, false, false],
          )

          yield* center.conditionEnded({ source: CORE_SOURCE, key: sessionNoticeKey("s1") })
          read = yield* readOf
          assert.isTrue(read.get(waiting.id))

          yield* center.markRead([other.id])
          read = yield* readOf
          assert.isTrue(read.get(other.id))

          yield* center.dismiss([mr.id])
          assert.deepStrictEqual(
            (yield* kept).map((one) => one.id),
            [waiting.id, other.id],
          )
          yield* center.dismiss()
          assert.strictEqual((yield* kept).length, 0)
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("keeps no secret, in memory or on disk", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-notices-" })
      const secret = "s3cr3t-value-of-the-vault"

      yield* withCenter(
        directory,
        Effect.gen(function* () {
          yield* (yield* Redactor).add(Redacted.make(secret))
          const sent = yield* (yield* NotificationCenter).notify(
            "forge",
            failed({
              title: literal(`api ${secret}`),
              body: { key: "forge.why", params: { why: secret } },
              data: { token: secret },
            }),
          )
          assert.deepStrictEqual(sent.title, literal(`api ${REDACTED_MARK}`))
          assert.deepStrictEqual(sent.body, {
            key: "forge.why",
            params: { why: REDACTED_MARK },
          })
          assert.deepStrictEqual(sent.data, { token: REDACTED_MARK })
        }),
      )

      const text = yield* fs.readFileString(join(directory, NOTIFICATIONS_FILE_NAME))
      assert.notInclude(text, secret)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
