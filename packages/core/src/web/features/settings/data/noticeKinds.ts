import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"

/** The notice kinds declared, the core's and the plugins', followed live. */
export const noticeKindsAtom = watchAtom(DaiveClient, "WatchNoticeKinds", undefined).pipe(
  Atom.keepAlive,
)
