import { Atom } from "effect/reactivity"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/**
 * What waits for me, ranked by the server (`WatchAttention`): one subscription for the app and its
 * plugins, alive across pages, subscribed again when the connection to the server comes back. The
 * desk, the tab's title and the sidebar's count read the same.
 */
export const attentionAtom = watchAtom(DaiveClient, "WatchAttention", undefined).pipe(
  Atom.keepAlive,
)
