import { AsyncResult, Atom } from "effect/reactivity"
import type { EventKind } from "../contracts/index.ts"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/**
 * Every kind of event Daive knows (`WatchEventKinds`): the core's, the plugins' and mine, followed
 * live and subscribed again once the connection is back. One subscription for the app and its
 * plugins, alive across pages: what an automation's events are picked from.
 */
export const eventKindsAtom = watchAtom(DaiveClient, "WatchEventKinds", undefined).pipe(
  Atom.keepAlive,
)

/** The kinds of event once read, `null` before. */
export const eventKindsValueAtom = Atom.make((get): ReadonlyArray<EventKind> | null => {
  const kinds = get(eventKindsAtom)
  return AsyncResult.isSuccess(kinds) ? kinds.value : null
})
