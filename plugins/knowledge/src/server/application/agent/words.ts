import { fenceUntrusted, lowestTrust, type Trust } from "@daive/sdk/contracts"
import type { SessionCall } from "@daive/sdk/server"
import { Effect } from "effect"
import type { Proof, Relation, Thing, ThingRow } from "../../../shared/index.ts"

/** What the tools answer: English, compact, one thing a line, each with who wrote it and from what. */

/** The most characters one answer holds. */
const ANSWER_AT_MOST = 60_000
/** How much of an item one part holds, about. */
const PART_CHARS = 20_000

const WROTE = { me: "the person", claude: "Claude", tool: "the person's tools" } as const

const day = (at: number): string => new Date(at).toISOString().slice(0, 10)

const proofOf = ({ by, at, source, quote }: Proof) => ({
  by: WROTE[by],
  on: day(at),
  ...(source === null ? {} : { from: source }),
  ...(quote === null ? {} : { quote }),
})

/** A thing in a list. */
export const rowLine = (row: ThingRow): string =>
  JSON.stringify({
    id: row.id,
    type: row.type,
    title: row.title,
    ...(row.label === null ? {} : { reference: row.label }),
    ...(row.summary === null ? {} : { summary: row.summary }),
    ...proofOf(row.proof),
  })

/** A thing whole. */
export const thingLine = (thing: Thing): string =>
  JSON.stringify({
    ...JSON.parse(rowLine(thing)),
    ...(Object.keys(thing.fields).length === 0 ? {} : { fields: thing.fields }),
    ...(thing.target === null
      ? {}
      : { address: thing.target.url, state: thing.target.state, tags: thing.target.tags }),
    ...(thing.text === null ? {} : { text: thing.text }),
  })

export const relationLine = ({ id, name, from, to, proof }: Relation): string =>
  JSON.stringify({ relation: name, from, to, id, ...proofOf(proof) })

export const trustOfAll = (all: ReadonlyArray<{ readonly proof: Proof }>): Trust =>
  lowestTrust(all.map(({ proof }) => proof.trust))

/** `text`, cut where an answer is too long to read. */
const cutAnswer = (text: string): string =>
  text.length <= ANSWER_AT_MOST
    ? text
    : `${text.slice(0, ANSWER_AT_MOST)}\n(cut here: ask for less)`

/**
 * `head`, then `body` as `trust` lets it be read: fenced when others wrote it; the session is
 * marked when anybody may have.
 */
export const answer = (
  head: string,
  body: string,
  trust: Trust,
  call: Pick<SessionCall, "markOutside">,
): Effect.Effect<string> =>
  Effect.as(
    trust === "outside" ? (call.markOutside ?? Effect.void) : Effect.void,
    `${head}\n\n${fenceUntrusted(cutAnswer(body), trust)}`,
  )

/** `text` in parts of about `PART_CHARS`, each ended between two paragraphs, or lines, when it can. */
export const partsOf = (text: string): ReadonlyArray<string> => {
  const parts: Array<string> = []
  let rest = text
  while (rest.length > PART_CHARS) {
    const head = rest.slice(0, PART_CHARS)
    const paragraph = head.lastIndexOf("\n\n")
    const line = head.lastIndexOf("\n")
    const least = PART_CHARS / 2
    const at = paragraph > least ? paragraph : line > least ? line : PART_CHARS
    parts.push(rest.slice(0, at))
    rest = rest.slice(at).replace(/^\n+/, "")
  }
  if (rest !== "" || parts.length === 0) parts.push(rest)
  return parts
}
