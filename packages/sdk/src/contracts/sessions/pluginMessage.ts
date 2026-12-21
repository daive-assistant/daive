import { Option, Schema } from "effect"
import { Text } from "../values/Text.ts"

/**
 * The envelope of a message a plugin sends a session it holds with a label
 * (`OwnSession.send(text, { label })`): one line before its text, which carries the label, then the
 * text as it was given. Pure and shared: the web draws it as a line of its own (`Round 7`), never
 * as a message of mine, and reads it again in a conversation rebuilt from Claude Code's transcript;
 * a plugin tells its own messages from mine in `watch` with it.
 *
 * Only the first line is read: nothing the text holds closes or changes the envelope. The label is
 * a `Text` as JSON, its `&`, `"`, `<` and `>` written as entities, so that it never ends the line.
 *
 * Only the core writes one: every text a session is sent goes through `inertPluginMessages` first,
 * and the core puts the envelope on afterwards for a plugin's labelled send alone. A text of mine,
 * or a plugin's without a label, that starts with the header is read as it was written.
 */

const OPEN = '<daive-message label="'
const CLOSE = '"/>'

/** The first line of a labelled message, and what follows it. */
const HEADER = /^<daive-message label="([^"<>\n]*)"\/>(?:\n|$)/

const decodeLabel = Schema.decodeUnknownOption(Text)

const ENTITIES: ReadonlyArray<readonly [string, string]> = [
  ["&", "&amp;"],
  ['"', "&quot;"],
  ["<", "&lt;"],
  [">", "&gt;"],
]

const escapeLabel = (raw: string): string =>
  ENTITIES.reduce((text, [char, entity]) => text.replaceAll(char, entity), raw)

const unescapeLabel = (escaped: string): string =>
  ENTITIES.toReversed().reduce((text, [char, entity]) => text.replaceAll(entity, char), escaped)

/** The opening of a header, wherever it is in a text; and the same made inert. */
const OPENING = /<daive-message/g
const INERT_OPENING = "<\u200Bdaive-message"

/**
 * `text` with every header of a labelled message it holds made inert: a zero-width space after its
 * `<`, which no one sees and `parsePluginMessage` never reads as one. Every header, not only a
 * first line: the letters and the line of a cancelled wait that the core puts before a message
 * are read before its header. The same text twice gives the same.
 */
export const inertPluginMessages = (text: string): string => text.replace(OPENING, INERT_OPENING)

/** The message `text` leaves as, labelled `label`. */
export const pluginMessageOf = (text: string, label: Text): string =>
  `${OPEN}${escapeLabel(JSON.stringify(label))}${CLOSE}\n${text}`

/**
 * The label a message starts with, and the text the plugin sent after it; `null` when it does not
 * start with one (a message of mine, a wake-up, letters), or when its label does not read as a
 * `Text`.
 */
export const parsePluginMessage = (
  message: string,
): { readonly label: Text; readonly text: string } | null => {
  const found = HEADER.exec(message)
  if (found === null) return null
  const [whole, raw] = found
  if (raw === undefined) return null
  let json: unknown
  try {
    json = JSON.parse(unescapeLabel(raw))
  } catch {
    return null
  }
  const label = decodeLabel(json)
  return Option.isNone(label) ? null : { label: label.value, text: message.slice(whole.length) }
}
