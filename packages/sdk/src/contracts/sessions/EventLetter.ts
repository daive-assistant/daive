import { inertMentions, UNTRUSTED_NOTICE } from "../actions/template.ts"
import type { DaiveEvent, EventKind } from "../events/Event.ts"
import type { ResolvedInput } from "../runs/Run.ts"
import type { RecordFieldType } from "../values/FieldType.ts"
import { lowestTrust, type Trust } from "../values/Trust.ts"
import { textOf, type Value } from "../values/Value.ts"
import { lettersOf } from "./letters.ts"

/**
 * The letter that tells Claude what happened to the targets its session listens to: the `events`
 * letter of `letters.ts`. Pure, on the model of `RunReport.ts`: Claude Code's transcript keeps it,
 * the web reads it back from there, and the rehearsal of a subscription shows the very text a
 * letter would carry. Nothing an event carries closes it: in its body each `<` is written
 * `\u003c`, in an attribute `&`, `<`, `>` and `"` are escaped, and a string that is not a
 * reference is fenced as data.
 */

export const EVENT_LETTER_LIMITS = {
  /** Events in one letter; the others are counted (`<more count="…"/>`). */
  events: 10,
  /** Characters of the text of one event. */
  text: 4_000,
} as const

/** What Claude reads at the end of a letter, in English. */
export const EVENT_TEXTS = {
  ask: "Events you listen to happened. If one calls for it, propose the offered agent: call the Agent tool with its subagent_type and a task; the person confirms. Otherwise go on, or say in one sentence why nothing is needed.",
  alone: (key: string) =>
    `The person lets you run ${key} without asking for this event, once: call it if it is needed.`,
} as const

/** One event as a letter tells it. */
export interface HeardEvent {
  readonly id: string
  /** Its whole name: `gitlab.merge_request.conflicts`. */
  readonly name: string
  /** The id of the listen it reached (`SessionListen.id`). */
  readonly listen: string
  /** Its target as its plugin says it: `team/api!42`. */
  readonly target: string
  /** Epoch milliseconds. */
  readonly at: number
  /** What Claude reads: the listen's `say`, rendered on the event (`eventInputsOf`). */
  readonly text: string
}

/** An agent a letter offers: its key (what follows `@agent-`), its label, and how it starts. */
export interface LetterOffer {
  readonly key: string
  readonly label: string
  readonly start: "ask" | "alone"
}

/** A reference: a string that goes in clear (an id, a SHA, `team/api!42`). */
const REFERENCE = /^[\w./!#:@-]{1,200}$/

/** `text` with no `<`: nothing in it can close the envelope. */
const inertAngles = (text: string): string => text.replace(/</g, "\\u003c")

/** A string of the event, as a letter may carry it. */
const eventString = (text: string): string => inertAngles(inertMentions(text))

const isReference = (text: string): boolean => REFERENCE.test(text)

/** What one value of the event's data gives, with the trust it reaches Claude with. */
const pieceOf = (
  type: RecordFieldType,
  value: Value,
  others: Trust,
): { readonly value: Value; readonly trust: Trust } | null => {
  if (value === null || value === undefined) return { value: null, trust: "own" }
  if (Array.isArray(value)) {
    const item = typeof type === "object" && "list" in type ? type.list : type
    const pieces = value.map((one) => pieceOf(item, one, others))
    const kept = pieces.filter((one) => one !== null)
    return {
      value: kept.map((one) => one.value),
      trust: lowestTrust(kept.map((one) => one.trust)),
    }
  }
  if (typeof value === "number") return Number.isFinite(value) ? { value, trust: "own" } : null
  if (typeof value === "boolean") return { value, trust: "own" }
  // A target says its label; any other object, its JSON.
  const text = textOf(value, type)
  const choices = typeof type === "object" && "choice" in type ? type.choice : null
  const inert = eventString(text)
  if (choices?.includes(text) === true || isReference(inert)) {
    return { value: inert, trust: "own" }
  }
  return { value: inert, trust: others }
}

/** `at` as `HH:MM` in `zone` (an IANA zone; UTC when it is not one). */
const clockOf = (at: number, zone: string): string => {
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(at))
  try {
    return format(zone)
  } catch {
    return format("UTC")
  }
}

/**
 * The inputs a listen's `say` is rendered with on `event`: `target` and `at` (`HH:MM` in `zone`),
 * trust `own`; then each field of the kind's data: a choice, a number, a boolean or a reference
 * (`^[\w./!#:@-]{1,200}$`), trust `own`; any other string, the event's trust and at least `team`,
 * so that `renderTemplate` fences it. Every string from the event goes through `inertMentions`,
 * and its `<` become `\u003c`.
 */
export const eventInputsOf = (
  kind: EventKind,
  event: DaiveEvent,
  target: string,
  zone: string,
): ReadonlyArray<ResolvedInput> => {
  const others = lowestTrust([event.trust, "team"])
  const inputs: Array<ResolvedInput> = [
    { name: "target", value: eventString(target), source: "target", trust: "own" },
    { name: "at", value: clockOf(event.at, zone), source: "value", trust: "own" },
  ]
  for (const [name, type] of Object.entries(kind.data.record)) {
    if (name === "target" || name === "at") continue
    const piece = pieceOf(type, (event.data[name] ?? null) as Value, others)
    if (piece === null) continue
    inputs.push({ name, value: piece.value, source: "value", trust: piece.trust })
  }
  return inputs
}

/** `text` as an attribute's value: nothing in it closes the attribute or the tag, nor names an agent. */
const attribute = (text: string): string =>
  inertMentions(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")

/** An attribute's value as it was before `attribute`. */
const unattribute = (text: string): string =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")

/** `at` as the envelope writes it: `2026-12-18T14:21:05Z`. */
const instantOf = (at: number): string => new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z")

/**
 * `text` cut to `EVENT_LETTER_LIMITS.text`; a fenced block the cut leaves open is closed, so that
 * what follows is never read as data.
 */
const cut = (text: string): string => {
  if (text.length <= EVENT_LETTER_LIMITS.text) return text
  let kept = `${text.slice(0, EVENT_LETTER_LIMITS.text - 1)}…`
  const notice = kept.lastIndexOf(`${UNTRUSTED_NOTICE}\n`)
  if (notice !== -1) {
    const after = kept.slice(notice + UNTRUSTED_NOTICE.length + 1)
    const fence = /^`{3,}/.exec(after)?.[0]
    if (fence !== undefined) {
      const body = after.slice(fence.length)
      const closed = body.split("\n").slice(1).includes(fence)
      if (!closed) kept = `${kept}\n${fence}`
    }
  }
  return kept
}

const OPEN = '<daive-events version="1">'
const CLOSE = "</daive-events>"

/**
 * The `events` letter for `events`, in the order given, at most `EVENT_LETTER_LIMITS.events` (the
 * latest), the others and `more` counted; then the agents it offers, and the sentence for Claude.
 * A target that is not a reference is left empty.
 */
export const eventLetterOf = (
  events: ReadonlyArray<HeardEvent>,
  offers: ReadonlyArray<LetterOffer>,
  more: number,
): string => {
  const kept = events.slice(-EVENT_LETTER_LIMITS.events)
  const counted = more + (events.length - kept.length)
  const alone = offers.filter((one) => one.start === "alone")
  const sentence = [EVENT_TEXTS.ask, ...alone.map((one) => EVENT_TEXTS.alone(one.key))].join(" ")
  return [
    OPEN,
    ...kept.flatMap((event) => {
      const target = isReference(inertMentions(event.target)) ? attribute(event.target) : ""
      return [
        `<event id="${attribute(event.id)}" name="${attribute(event.name)}" listen="${attribute(event.listen)}" target="${target}" at="${instantOf(event.at)}">`,
        inertAngles(cut(event.text)),
        "</event>",
      ]
    }),
    ...(counted > 0 ? [`<more count="${counted}"/>`] : []),
    ...offers.map(
      (offer) =>
        `<offer agent="${attribute(offer.key)}" label="${attribute(offer.label)}" start="${offer.start}"/>`,
    ),
    CLOSE,
    sentence,
  ].join("\n")
}

const EVENT =
  /^<event id="([^"]*)" name="([^"]*)" listen="([^"]*)" target="([^"]*)" at="([^"]*)">$/gm
const OFFER = /^<offer agent="([^"]*)" label="([^"]*)" start="(ask|alone)"\/>$/gm
const MORE = /^<more count="(\d+)"\/>$/m

/** Reads back the `events` letter a message starts with; `null`: it carries none. */
export const parseEventLetter = (
  text: string,
): {
  readonly events: ReadonlyArray<Omit<HeardEvent, "text">>
  readonly offers: ReadonlyArray<LetterOffer>
  readonly more: number
} | null => {
  const letter = lettersOf(text)?.letters.find((one) => one.from === "events")
  if (letter === undefined) return null
  const events = [...letter.text.matchAll(EVENT)].map(([, id, name, listen, target, at]) => ({
    id: unattribute(id ?? ""),
    name: unattribute(name ?? ""),
    listen: unattribute(listen ?? ""),
    target: unattribute(target ?? ""),
    at: Date.parse(at ?? ""),
  }))
  const offers = [...letter.text.matchAll(OFFER)].map(([, key, label, start]) => ({
    key: unattribute(key ?? ""),
    label: unattribute(label ?? ""),
    start: start === "alone" ? ("alone" as const) : ("ask" as const),
  }))
  const more = Number(MORE.exec(letter.text)?.[1] ?? 0)
  return { events, offers, more }
}
