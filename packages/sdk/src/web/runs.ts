import { Atom } from "effect/reactivity"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/** One run (`WatchRun`), as it changes: the app's pages and a plugin's web read the same. */
export const runAtom = Atom.family((id: string) => watchAtom(DaiveClient, "WatchRun", { id }))
