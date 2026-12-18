/**
 * The letters Daive puts before a message of a session I opened: what it owes Claude (the end of a
 * run it launched, `runs`; an event the session listens to, `events`). Each is an envelope,
 * `<daive-<sender> …>…</daive-<sender>>`, then one sentence for Claude on the line after it. They
 * leave together, one per sender, in a turn of their own or glued before my message
 * (`envelopes + "\n\n" + my text`). Pure and shared: the web reads them back from Claude Code's
 * transcript, and nothing written outside closes an envelope (each sender escapes its own text).
 */

/** Who writes a letter: the runs launched from the session, or the events it listens to. */
export type LetterSender = "runs" | "events"

/** One letter, as it was sent: its envelope and the sentence for Claude that follows it. */
export interface SentLetter {
  readonly from: LetterSender
  readonly text: string
}

/** An envelope at the start, the sentence on the line after it, and the blank line that follows. */
const LETTER = /^<daive-(runs|events)(?=[\s>])[^>]*>[\s\S]*?<\/daive-\1>\n[^\n]*(?:\n\n|\n|$)/

/** The letters `letters` joined as they leave, before my text if there is one. */
export const lettersMessageOf = (letters: ReadonlyArray<string>, mine = ""): string =>
  [...letters.map((letter) => letter.trimEnd()), ...(mine === "" ? [] : [mine])].join("\n\n")

/**
 * The letters a message starts with, in order (each envelope, and the sentence for Claude that
 * follows it), then what I wrote after them (maybe ""). `null`: it starts with no letter.
 */
export const lettersOf = (
  text: string,
): {
  readonly letters: ReadonlyArray<SentLetter>
  readonly rest: string
} | null => {
  const letters: Array<SentLetter> = []
  let rest = text
  for (;;) {
    const found = LETTER.exec(rest)
    if (found === null) break
    const [whole, from] = found
    letters.push({ from: from as LetterSender, text: whole.trimEnd() })
    rest = rest.slice(whole.length)
  }
  return letters.length === 0 ? null : { letters, rest }
}
