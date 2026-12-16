import { Atom } from "effect/reactivity"
import type { SessionSlashCommand } from "../contracts/index.ts"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/**
 * The sessions Daive holds (`WatchSessions`), the latest first: one subscription for the app and
 * its plugins, alive across pages, subscribed again when the connection to the server comes back.
 * The server sends the whole list at once on every subscription, then each change.
 */
export const heldSessionsAtom = watchAtom(DaiveClient, "WatchSessions", undefined).pipe(
  Atom.keepAlive,
)

/**
 * Whether the connection to the server is lost, as the shell's banner tells it: `true` while
 * nothing sent reaches the server, and what is read may be stale. The app keeps it up to date.
 */
export const connectionLostAtom = Atom.make(false).pipe(Atom.keepAlive)

const NONE_TOLD: ReadonlyArray<SessionSlashCommand> | null = null

/**
 * The slash commands Claude Code reported for the session `id` (`WatchSessionSlashCommands`):
 * its skills, its own commands and MCP prompts, as its last process told them; `null` while none
 * did (a process opens at the first turn and may be closed to make room).
 */
export const sessionSlashCommandsAtom = Atom.family((id: string) =>
  watchAtom(DaiveClient, "WatchSessionSlashCommands", { id }, { initialValue: NONE_TOLD }),
)
