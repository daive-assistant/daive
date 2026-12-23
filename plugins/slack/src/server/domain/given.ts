import { plainLine } from "@daive/sdk/contracts"
import type { Written } from "./message.ts"
import { plainOf } from "./plain.ts"
import { mentionsOf } from "./reason.ts"

/** What Claude, or a script of mine, is given of the messages it reads (pure). */

/** The messages given at once, at most, and their characters: past them, the oldest are left out. */
export const MESSAGES_AT_MOST = 200
const CHARACTERS = 60_000

/** One message is cut past this. */
const TEXT_MAX = 8_000

/** The characters around the words of a message: its thread, its time, its author. */
const AROUND = 150

/** A message as it is given. What is `false` or empty is left out. */
export type Given = {
  readonly thread: string
  readonly at: string
  readonly from: string
  readonly text: string
  readonly mine?: true
  readonly for_me?: true
  readonly app?: true
  readonly files?: ReadonlyArray<string>
}

/** The people the names of whom are needed to give, or to show, `messages`. */
export const namedIn = (
  messages: ReadonlyArray<Pick<Written, "from" | "text">>,
): ReadonlyArray<string> => [
  ...new Set(
    messages.flatMap(({ from, text }) => [...(from === null ? [] : [from]), ...mentionsOf(text)]),
  ),
]

export const givenOf = (
  message: Written,
  known: {
    readonly names: ReadonlyMap<string, string>
    readonly me: string
    readonly forMe: boolean
  },
): Given => {
  const { channel, ts, thread, from, as, app, files } = message
  const { names, me, forMe } = known
  const text = plainOf(message.text, names)
  const mine = from === me
  const name = (from === null ? undefined : names.get(from)) ?? as ?? from ?? "unknown"
  return {
    thread: `${channel}:${thread ?? ts}`,
    at: new Date(Number(ts) * 1000).toISOString(),
    from: plainLine(name, 80),
    text: text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}… (cut)` : text,
    ...(mine ? { mine: true } : {}),
    ...(forMe ? { for_me: true } : {}),
    ...(app && !mine ? { app: true } : {}),
    ...(files.length === 0 ? {} : { files: files.slice(0, 20).map((one) => plainLine(one, 200)) }),
  }
}

/**
 * The last of `messages` (the oldest first) that fit: `limit` of them, and what a model reads at
 * once. `keepFirst`: the first one too, whatever is left out after it.
 */
export const fitting = (
  messages: ReadonlyArray<Written>,
  limit: number,
  keepFirst = false,
): ReadonlyArray<Written> => {
  const sizeOf = ({ text }: Written) => Math.min(text.length, TEXT_MAX) + AROUND
  const first = keepFirst ? messages.slice(0, 1) : []
  const rest = messages.slice(first.length)
  let left = CHARACTERS - first.reduce((sum, one) => sum + sizeOf(one), 0)
  let from = rest.length
  while (from > 0 && rest.length - from + first.length < limit) {
    const size = sizeOf(rest[from - 1] as Written)
    if (size > left) break
    left -= size
    from--
  }
  return [...first, ...rest.slice(from)]
}
