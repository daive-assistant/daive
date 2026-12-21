/** What Claude says of a note of my review: `done`, `not done`, or a question. */
export interface Claim {
  readonly said: "done" | "notDone" | "question"
  /** What follows the dash, cut to 200 characters; "" when nothing does. */
  readonly words: string
}

/** The longest words of a claim that are kept. */
export const CLAIM_WORDS_LIMIT = 200

const SAID: Readonly<Record<string, Claim["said"]>> = {
  done: "done",
  "not done": "notDone",
  question: "question",
}

/**
 * `#2: done`, `#3: not done — why`, `#4: question — what`: after an optional bullet (`-`, `*`,
 * `+`, `1.`), bold and italics marks dropped, any dash before the words.
 */
const LINE =
  /^\s*(?:[-*+]\s+|\d+[.)]\s+)?#(\d{1,4})\s*:\s*(done|not\s+done|question)\b\s*(?:[—–-]+\s*(.*))?$/i

/**
 * The claims of `text`, a message of Claude, by the number of the note they are about: one per
 * line that reads as one; for a number said twice, the last line wins. Pure.
 */
export const claimsOf = (text: string): ReadonlyMap<number, Claim> => {
  const found = new Map<number, Claim>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replaceAll("**", "").replaceAll("__", "").replaceAll("`", "")
    const match = LINE.exec(line)
    if (match === null) continue
    const n = Number(match[1])
    const said = SAID[(match[2] ?? "").toLowerCase().replace(/\s+/g, " ")]
    if (said === undefined || n < 1) continue
    const words = (match[3] ?? "")
      .trim()
      .replace(/^["“](.*)["”]$/, "$1")
      .slice(0, CLAIM_WORDS_LIMIT)
    found.delete(n)
    found.set(n, { said, words })
  }
  return found
}
