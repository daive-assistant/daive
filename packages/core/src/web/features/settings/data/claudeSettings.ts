import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"

/** Claude Code's user `settings.json`, without its secrets, followed live. */
export const claudeSettingsAtom = watchAtom(DaiveClient, "WatchClaudeSettings", undefined).pipe(
  Atom.keepAlive,
)

/** A change of that file, made on the revision the page read. */
export const setClaudeSettingsAtom = DaiveClient.mutation("SetClaudeSettings")
