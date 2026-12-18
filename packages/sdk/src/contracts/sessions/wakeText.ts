import type { SessionSleep, Wake } from "./Sleep.ts"

/**
 * The message a sleeping session wakes up with, and the line put before my message when it
 * cancels Claude's wait. Pure and shared: the web shows exactly what Claude received, and reads it
 * again in a conversation rebuilt from Claude Code's transcript.
 *
 * Nothing written outside enters it: the event's name, the id of what it happened to when it is a
 * plain reference, and the facts of its fields of type `choice`, `number` or `boolean` alone
 * (`eventFactsOf`); never a `string` field, never `about`, never a source's label. The note is
 * Claude's own, its `<` and `>` removed so that it never closes the block.
 */

const OPEN = "<daive-wake"
const CLOSE = "</daive-wake>"

/** An entity's id written in the message only when it is a plain reference. */
const PLAIN_ID = /^[\w./!#:@-]{1,200}$/

/** A sleep's id, as `wakeMessageOf` writes it and `parseWakeMessage` reads it back. */
const SLEEP_ID = /^[\w-]{1,64}$/

/** `minutes` in words: "1 minute", "45 minutes", "3 hours", "2 days". */
const spanOf = (ms: number): string => {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 120) return `${minutes} minute${minutes === 1 ? "" : "s"}`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} hours`
  return `${Math.round(hours / 24)} days`
}

/** The note as it enters the block: no `<` nor `>`, trimmed. */
export const inertNoteOf = (note: string): string => note.replace(/[<>]/g, "").trim()

/** `(pipeline: failed, count: 2)`, or nothing. */
const factsText = (facts: Readonly<Record<string, string | number | boolean>>): string => {
  const entries = Object.entries(facts)
  if (entries.length === 0) return ""
  return ` (${entries.map(([name, value]) => `${name}: ${String(value)}`).join(", ")})`
}

/** The event `name` on what it waited for, when that is a plain reference. */
const eventOn = (sleep: SessionSleep, name: string): string => {
  const id = sleep.until?.entity?.id
  return id !== undefined && PLAIN_ID.test(id) ? `${name} on ${id}` : name
}

/** Why it wakes up now, in the second line of the message. */
const whyOf = (sleep: SessionSleep, wake: Wake, now: number): string => {
  const asleepFor = spanOf(now - (sleep.since ?? now))
  switch (wake._tag) {
    case "Event":
      return `${eventOn(sleep, wake.name)}${factsText(wake.facts)}, ${asleepFor} after you fell asleep`
    case "Deadline": {
      const waited = spanOf(sleep.deadline - (sleep.since ?? sleep.deadline))
      const missed =
        sleep.until === null ? "" : `; ${eventOn(sleep, sleep.until.name)} did not happen`
      const late =
        wake.why === "onTime"
          ? ""
          : wake.why === "off"
            ? `; Daive was not running: this is ${spanOf(wake.lateMs)} late`
            : `; the machine was asleep: this is ${spanOf(wake.lateMs)} late`
      return `the deadline passed (${waited})${missed}${late}`
    }
    case "Me":
      return "the person woke you up"
  }
}

/** The message `sleep` wakes up with, for `wake`, at `now`; `note` is the one Claude left. */
export const wakeMessageOf = (
  sleep: SessionSleep,
  note: string,
  wake: Wake,
  now: number,
): string => {
  const id = SLEEP_ID.test(sleep.id) ? sleep.id : "sleep"
  const kept = inertNoteOf(note)
  return [
    `${OPEN} id="${id}">`,
    `You asked Daive to wake you up. Why now: ${whyOf(sleep, wake, now)}.`,
    ...(kept === "" ? [] : [`Your note: ${kept}`]),
    "Things may have moved since: check before you act. You may sleep again with the same tool.",
    CLOSE,
  ].join("\n")
}

/** Put before my message when it cancels Claude's wait. */
export const cancelledPrefixOf = (sleepId: string): string =>
  `${OPEN} id="${SLEEP_ID.test(sleepId) ? sleepId : "sleep"}" cancelled>The person wrote: your wake-up is cancelled.${CLOSE}\n`

const BLOCK = /^<daive-wake id="([\w-]{1,64})"( cancelled)?>([\s\S]*?)<\/daive-wake>\n?/

/**
 * The block a message starts with, if it does: the sleep's id, whether my message cancelled it,
 * and what follows (my message, or nothing for a wake-up).
 */
export const parseWakeMessage = (
  text: string,
): { readonly id: string; readonly cancelled: boolean; readonly rest: string } | null => {
  const found = BLOCK.exec(text)
  if (found === null) return null
  const [whole, id, cancelled] = found
  if (id === undefined) return null
  return { id, cancelled: cancelled !== undefined, rest: text.slice(whole.length) }
}
