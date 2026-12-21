import { Atom } from "effect/reactivity"
import { DaiveClient } from "./client.ts"
import { watchAtom, watchStream } from "./watch.ts"

/** One run (`WatchRun`), as it changes: the app's pages and a plugin's web read the same. */
export const runAtom = Atom.family((id: string) => watchAtom(DaiveClient, "WatchRun", { id }))

/** What "Try it" runs: `command` in `path`, a folder of the workspace `workspace` (`TryCommand`). */
export interface TriedCommand {
  readonly workspace: string
  readonly path: string
  readonly command: string
}

/**
 * The key of `tryCommandAtom`: what is tried and the `attempt` it is (a number that goes up for
 * "Try it again", so that the same command runs anew). A key is a string, so that two reads of the
 * same try are one command.
 */
export const tryKeyOf = (tried: TriedCommand, attempt: number): string =>
  JSON.stringify([tried.workspace, tried.path, tried.command, attempt])

/**
 * What a command tried before any launch prints, then how it ended (`TryCommand`): the last
 * output the server sent, `end` `null` while it runs. The command runs while the atom is read and
 * is stopped when the last reader goes (the stream closes): never `Atom.keepAlive` it, and never
 * wrapped in `reconnecting`, which would run the command again.
 */
export const tryCommandAtom = Atom.family((key: string) => {
  const [workspace, path, command] = JSON.parse(key) as [string, string, string, number]
  return DaiveClient.runtime.atom(
    watchStream(DaiveClient, "TryCommand", { workspace, path, command }),
  )
})
