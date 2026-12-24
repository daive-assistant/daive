import { plainLine, textOf, type Value } from "@daive/sdk/contracts"
import type { Thing } from "../../../shared/index.ts"
import type { ThingWrite } from "../../ports.ts"

/** A relation as a line says it, its ends by their titles. */
interface Tie {
  readonly name: string
  readonly from: string
  readonly to: string
}

/** What a thing is worth showing by: its title, its summary, its text and its fields, by name. */
type Said = Pick<ThingWrite, "title" | "summary" | "text" | "fields">

const sayingsOf = ({ title, summary, text, fields }: Said): ReadonlyMap<string, string> =>
  new Map(
    Object.entries<Value>({ title, ...fields, summary, text }).map(([name, value]) => [
      name,
      textOf(value),
    ]),
  )

/**
 * What the card of a write shows, as its characters are: `+` for what is new, `~` for what changes,
 * `-` for what goes, each with the sentence it comes from. Of a thing that changes, what stays as it
 * was is not said, and what a change writes over is: that is what I would lose.
 */
export const cardText = (what: {
  /** Each thing as it will be, and as it was (`null`: a new one). */
  readonly things: ReadonlyArray<{ readonly thing: ThingWrite; readonly before: Thing | null }>
  readonly relations: ReadonlyArray<Tie & { readonly quote: string | null }>
  readonly summaries: ReadonlyArray<{
    readonly title: string
    readonly summary: string
    readonly before: string | null
  }>
  readonly removed: {
    readonly things: ReadonlyArray<Pick<Thing, "id" | "type" | "title">>
    readonly relations: ReadonlyArray<Tie>
  }
}): string => {
  const indented = (text: string) => text.replaceAll("\n", "\n    ")
  const block = (head: string, lines: ReadonlyArray<string>) =>
    [head, ...lines.map((line) => `    ${indented(line)}`)].join("\n")
  const quoted = (quote: string | null) => (quote === null ? [] : [`« ${quote} »`])
  /** A title stands on one line: none can look like another line of the card. */
  const tie = ({ name, from, to }: Tie) => `${plainLine(from)}  ${name}  ${plainLine(to)}`
  const named = (name: string, words: string) =>
    name === "summary" || name === "text" ? words : `${name}: ${words}`

  const thingBlock = ({ thing, before }: (typeof what.things)[number]): string => {
    const was = before === null ? new Map<string, string>() : sayingsOf(before)
    const lines = [...sayingsOf(thing)].flatMap(([name, words]) => {
      const former = was.get(name) ?? ""
      if (words === former) return []
      return [
        ...(former === "" ? [] : [`- ${name}: ${former}`]),
        // The new title is what the block starts with.
        ...(words === "" || name === "title" ? [] : [named(name, words)]),
      ]
    })
    const head = `${thing.type}  ${plainLine(thing.title)}`
    return block(before === null ? `+ ${head}` : `~ ${head}  (${before.id})`, [
      ...lines,
      ...quoted(thing.quote),
    ])
  }

  return [
    ...what.things.map(thingBlock),
    ...what.relations.map((one) => block(`+ ${tie(one)}`, quoted(one.quote))),
    ...what.summaries.map(({ title, summary, before }) =>
      block(`~ ${plainLine(title)}`, [
        ...(before === null || before === summary ? [] : [`- summary: ${before}`]),
        summary,
      ]),
    ),
    ...what.removed.things.map(({ id, type, title }) => `- ${type}  ${plainLine(title)}  (${id})`),
    ...what.removed.relations.map((one) => `- ${tie(one)}`),
  ].join("\n\n")
}
