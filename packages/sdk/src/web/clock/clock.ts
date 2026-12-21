import { Atom } from "effect/reactivity"
import { DaiveClient } from "../client.ts"
import { watchAtom } from "../watch.ts"

/**
 * What the core's clock tells (`WatchClock`), followed live: when its presence last changed, so
 * that a page reads `ListPresence` again only then. One subscription for the app and its plugins,
 * alive across pages, subscribed again once the connection is back.
 */
export const clockAtom = watchAtom(DaiveClient, "WatchClock", undefined).pipe(Atom.keepAlive)
