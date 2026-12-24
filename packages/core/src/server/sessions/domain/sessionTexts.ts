/**
 * What was said in a session, read from its conversation (`SessionTexts` of the SDK): what Claude
 * was asked, out of what Daive puts around it, and what Claude said. Never a call of a tool, its
 * result, what Claude thought, nor a `!` command and what it printed. Pure: the core scrubs and cuts
 * these words (`turnTextOf`) before a plugin gets them.
 */
import {
  commandInputOf,
  commandOutputOf,
  isCommandCaveat,
  lettersOf,
  parsePluginMessage,
  parseWakeMessage,
  ranCommandOf,
  SESSION_TURN_LIMITS,
  type SessionEntry,
  type SessionTurn,
} from "@daive/sdk/contracts"
import { cutText } from "./cutText.ts"

/** The words of the message `text`, out of what Daive puts around them; "" when it has none. */
const askedIn = (text: string): string => {
  const mine = lettersOf(text)?.rest ?? text
  // A wake-up is Daive's own message; the line that says one is cancelled goes before mine.
  const wake = parseWakeMessage(mine)
  const words = wake === null ? mine : wake.cancelled ? wake.rest : ""
  const isCommand =
    isCommandCaveat(words) ||
    ranCommandOf(words) !== null ||
    commandInputOf(words) !== null ||
    commandOutputOf(words) !== null
  return isCommand ? "" : (parsePluginMessage(words)?.text ?? words)
}

/** What was said in `entries`, in order, each text whole: a message without a word is left out. */
export const textsOf = (entries: ReadonlyArray<SessionEntry>): ReadonlyArray<SessionTurn> =>
  entries.flatMap(({ at, event }): ReadonlyArray<SessionTurn> => {
    const said =
      event._tag === "UserMessage"
        ? { at, who: "me" as const, text: askedIn(event.text).trim() }
        : event._tag === "AssistantText"
          ? { at, who: "claude" as const, text: event.text.trim() }
          : null
    return said === null || said.text === "" ? [] : [said]
  })

/** A text as a plugin gets it, once scrubbed: `SESSION_TURN_LIMITS.text` characters at most. */
export const turnTextOf = (scrubbed: string): string => cutText(scrubbed, SESSION_TURN_LIMITS.text)
