import { Effect, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { Session, type SessionSlashCommand } from "../contracts/index.ts"
import { DaiveClient } from "./client.ts"
import { keepById } from "./keep.ts"
import { foldedConversation } from "./sessionEntries.ts"
import { watchAtom } from "./watch.ts"

/**
 * The sessions Daive holds (`WatchSessions`), the latest first: one subscription for the app and
 * its plugins, alive across pages, subscribed again when the connection to the server comes back.
 * The server sends the whole list at once on every subscription, then each change; a session that
 * did not change stays the very object it was (`keepById`), and a replay that changes nothing
 * changes nothing.
 */
export const heldSessionsAtom = watchAtom(DaiveClient, "WatchSessions", undefined, {
  keep: keepById(Session),
}).pipe(Atom.keepAlive)

/**
 * One session: `undefined` while the sessions are unread, `null` when Daive holds none of that id.
 * It changes only when that session does: a page or a tile that reads it is not drawn again when
 * another session moves.
 */
export const sessionAtom = Atom.family((id: string) =>
  Atom.make((get): Session | null | undefined => {
    const sessions = get(heldSessionsAtom)
    if (!AsyncResult.isSuccess(sessions)) return undefined
    return sessions.value.find((one) => one.id === id) ?? null
  }),
)

/** How long the entries of a session stay without a reader: going away and back reads nothing. */
const ENTRIES_IDLE = "1 minute"

/**
 * The entries of the session `id` as far as the server sent them (`WatchSession`), one array per
 * batch; alive a minute without a reader. A plugin's web reads them here rather than subscribing
 * a second time.
 */
export const sessionEntriesAtom = Atom.family((id: string) =>
  DaiveClient.runtime
    .atom(
      foldedConversation(
        Stream.unwrap(
          Effect.gen(function* () {
            const client = yield* DaiveClient
            return client("WatchSession", { id })
          }),
        ),
      ),
    )
    .pipe(Atom.setIdleTTL(ENTRIES_IDLE)),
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
