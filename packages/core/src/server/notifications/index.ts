/**
 * The notifications context: what Daive tells the person, and the declared kinds of what it
 * tells, the core's among them.
 */
import { CORE_SOURCE } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { NoticeKinds } from "./application/NoticeKinds.ts"
import { NotificationCenter } from "./application/NotificationCenter.ts"
import { CORE_NOTICE_KINDS } from "./domain/coreKinds.ts"

export { NoticeKinds } from "./application/NoticeKinds.ts"
export { NotificationCenter } from "./application/NotificationCenter.ts"
export {
  CORE_NOTICE_KINDS,
  QUOTA_REACHED_KEY,
  QUOTA_REACHED_KIND,
  RUN_NOTICE_KIND,
  type SessionNoticeOf,
  sessionNoticeKey,
  sessionNoticeKind,
} from "./domain/coreKinds.ts"
export {
  NOTIFICATIONS_FILE_NAME,
  NOTIFICATIONS_FILE_SPEC,
  NotificationsFile,
} from "./domain/notificationsFile.ts"
export {
  type Condition,
  endedConditions,
  isAbout,
  pageOf,
  scrubbedNotification,
  withConditionEnded,
  withNotification,
} from "./domain/rules.ts"
export { NotificationHandlers } from "./rpc/handlers.ts"

/** The core's own kinds, declared for as long as the server runs. */
const CoreKinds = Layer.effectDiscard(
  Effect.gen(function* () {
    const kinds = yield* NoticeKinds
    yield* kinds.declare(CORE_SOURCE, CORE_NOTICE_KINDS)
  }),
)

/** Every service of the context. Needs `Home`, `Redactor` and `Preferences`. */
export const NotificationsLive = NotificationCenter.layer.pipe(
  Layer.provideMerge(CoreKinds.pipe(Layer.provideMerge(NoticeKinds.layer))),
)
