import {
  lowestTrust,
  parseTargetKey,
  type Refused,
  type Trust,
  targetKey,
  type Value,
} from "@daive/sdk/contracts"
import { Catalog } from "@daive/sdk/server"
import { Effect } from "effect"
import {
  isOfTools,
  type Ontology,
  relationIssues,
  type Thing,
  type TOOLS,
  typeNamed,
  typeOfKind,
  type WrittenThing,
  writtenIssues,
} from "../../../shared/index.ts"
import { foldTitle } from "../../domain/words.ts"
import type { Base, Changes, EndWrite, ThingWrite, TitledRelation, Writing } from "../../ports.ts"
import { cardText } from "./card.ts"
import type { English } from "./english.ts"
import type { WaitingItem } from "./files.ts"
import { titleOf } from "./targets.ts"

/**
 * What a call of `knowledge_write` would write, worked out before anything is asked or sent: every
 * end resolved, every problem told at once, in English, so that Claude mends its call in one go.
 */

export type WriteArgs = NonNullable<(typeof TOOLS.write)["~input"]>

export interface WritePlan {
  readonly writing: Writing
  readonly changes: Changes
  /** Exactly what will be written, as the card shows it. */
  readonly text: string
  /** How many things and relations go, those a removed thing takes with it included. */
  readonly removed: number
}

/** A thing a relation or a summary names, wherever it is. */
export interface NamedEnd {
  readonly end: EndWrite
  readonly type: string
  readonly title: string
}

type NotPlanned = { readonly message: string }

/** Where what is written comes from, by the item it was read in, else by the session that says it. */
export const writingOf = (
  item: WaitingItem | null,
  session: { readonly id: string; readonly title: string; readonly readOutside: boolean },
): Writing => {
  const { source, learnedIn, trust } = originOf(item, session)
  return {
    by: "claude",
    session: learnedIn,
    source,
    trust: lowestTrust([trust, session.readOutside ? "outside" : "own"]),
  }
}

const originOf = (
  item: WaitingItem | null,
  session: { readonly id: string; readonly title: string },
): { readonly source: string; readonly learnedIn: string | null; readonly trust: Trust } => {
  if (item === null) {
    return { source: `Session « ${session.title} »`, learnedIn: session.id, trust: "own" }
  }
  const outside = item.outside ? "outside" : null
  switch (item.of._tag) {
    case "Session":
      return {
        source: `Session « ${item.title} »`,
        learnedIn: item.of.session,
        trust: outside ?? "own",
      }
    case "Note":
      return {
        source: `Note « ${item.title} »`,
        learnedIn: item.of.session,
        trust: outside ?? "own",
      }
    case "Target":
      return { source: item.title, learnedIn: null, trust: outside ?? "team" }
  }
}

export const planWrite = (parts: {
  readonly args: WriteArgs
  readonly ontology: Ontology
  readonly base: Base
  readonly english: English
  readonly writing: Writing
}): Effect.Effect<WritePlan, NotPlanned, Catalog> =>
  Effect.gen(function* () {
    const { args, ontology, base, english, writing } = parts
    const catalog = yield* Catalog
    const problems: Array<string> = []
    const unreadable = ({ message }: Refused): NotPlanned => ({
      message: `Nothing was written. ${english.say(message)}`,
    })
    const read = <A>(effect: Effect.Effect<A, Refused>) => Effect.mapError(effect, unreadable)

    type Card = Parameters<typeof cardText>[0]
    const things: Array<ThingWrite> = []
    const thingsShown: Array<Card["things"][number]> = []
    const named = new Map<string, NamedEnd>()
    for (const [i, given] of (args.things ?? []).entries()) {
      const at = `things.${i}`
      const before = given.id === undefined ? null : yield* read(thingOf(base, given.id))
      if (given.id !== undefined) {
        const why = whyNotChanged(given, before)
        if (why !== null) {
          problems.push(`${at}: ${why}`)
          continue
        }
      }
      const thing = thingWritten(ontology, given, before)
      problems.push(
        ...english.issues(
          writtenIssues(ontology, thing).map((issue) => ({
            ...issue,
            at: issue.at === undefined ? at : `${at}.${issue.at}`,
          })),
        ),
      )
      if (before === null) {
        const twin = things.some(
          (one) => one.id === null && one.type === thing.type && isSameTitle(one, thing),
        )
        if (twin) problems.push(`${at}: another thing of this call has this title and this type.`)
        const known = typeNamed(ontology, thing.type)
        if (known !== undefined && !isOfTools(known)) {
          const close = yield* read(base.close(thing.type, closeText(thing)))
          const near = yield* Effect.forEach(
            close.filter(({ id }) => given.distinctFrom?.includes(id) !== true),
            ({ id }) => Effect.map(read(base.thing(id)), (one) => ({ id, thing: one })),
          )
          if (near.length > 0) {
            problems.push(
              `${at}: « ${thing.title} » is close to what the base has: ${near.map(({ id, thing: one }) => (one === null ? id : nameOf(one))).join(", ")}. Change that one by its id, or name it in distinctFrom when yours is another thing.`,
            )
          }
        }
      }
      if (given.as !== undefined) {
        if (named.has(given.as)) problems.push(`${at}.as: ${given.as} is there twice.`)
        named.set(given.as, {
          end: before === null ? { as: given.as } : { id: before.id },
          type: thing.type,
          title: thing.title,
        })
      }
      things.push(thing)
      thingsShown.push({ thing, before })
    }

    const found = new Map<string, NamedEnd | string>()
    /** The thing `text` names, or why it names none. */
    const endOf = (text: string): Effect.Effect<NamedEnd | string, NotPlanned> =>
      Effect.gen(function* () {
        const known = named.get(text) ?? found.get(text)
        if (known !== undefined) return known
        const end = text.startsWith("$")
          ? `no thing of this call is ${text}.`
          : yield* resolveEnd({ text, ontology, base, catalog, read })
        found.set(text, end)
        return end
      })

    const relations: Array<Changes["relations"][number]> = []
    const lines: Array<Card["relations"][number]> = []
    for (const [i, given] of (args.relations ?? []).entries()) {
      const at = `relations.${i}`
      const from = yield* endOf(given.from)
      const to = yield* endOf(given.to)
      if (typeof from === "string") problems.push(`${at}.from: ${from}`)
      if (typeof to === "string") problems.push(`${at}.to: ${to}`)
      if (typeof from === "string" || typeof to === "string") continue
      const issues = relationIssues(ontology, { name: given.name, from: from.type, to: to.type })
      problems.push(...english.issues(issues.map((issue) => ({ ...issue, at }))))
      relations.push({ name: given.name, from: from.end, to: to.end, quote: given.quote })
      lines.push({ name: given.name, from: from.title, to: to.title, quote: given.quote })
    }

    const summaries: Array<Changes["summaries"][number]> = []
    const summed: Array<Card["summaries"][number]> = []
    for (const [i, given] of (args.summaries ?? []).entries()) {
      const at = `summaries.${i}`
      const of = yield* endOf(given.of)
      if (typeof of === "string") {
        problems.push(`${at}.of: ${of}`)
        continue
      }
      const type = typeNamed(ontology, of.type)
      if (type === undefined || !isOfTools(type)) {
        problems.push(`${at}: ${given.of} is not of the person's tools: change it in things.`)
        continue
      }
      const held = "as" in of.end ? null : "id" in of.end ? of.end.id : targetKey(of.end.ref)
      const before = held === null ? null : yield* read(base.thing(held))
      summaries.push({ of: of.end, summary: given.summary })
      summed.push({
        title: of.title,
        summary: given.summary,
        before: before?.summary ?? null,
      })
    }

    const remove = [...new Set(args.remove ?? [])]
    const going = remove.length === 0 ? [] : yield* read(base.goingWith(remove))
    const removed: Array<Thing> = []
    for (const [i, id] of (args.remove ?? []).entries()) {
      const thing = yield* read(base.thing(id))
      const why = whyNotRemoved(id, thing, going)
      if (why !== null) problems.push(`remove.${i}: ${why}`)
      else if (thing !== null && !removed.some((one) => one.id === id)) removed.push(thing)
    }

    if (problems.length > 0) {
      return yield* Effect.fail({
        message: `Nothing was written. ${problems.length === 1 ? "" : "All of this is wrong:\n"}${problems.join("\n")}`,
      })
    }
    const changes: Changes = {
      things,
      relations,
      summaries,
      targets: [],
      remove,
    }
    if (things.length + relations.length + summaries.length + changes.remove.length === 0) {
      return yield* Effect.fail({ message: "There is nothing to write in this call." })
    }
    return {
      writing,
      changes,
      text: cardText({
        things: thingsShown,
        relations: lines,
        summaries: summed,
        removed: {
          things: removed,
          relations: going.map(({ relation, from, to }) => ({ name: relation.name, from, to })),
        },
      }),
      removed: removed.length + going.length,
    }
  })

/** A thing in a refusal, which nothing fences: words anybody may have written are left out. */
const nameOf = ({ id, title, proof }: Thing): string =>
  proof.trust === "outside" ? id : `${id} « ${title} »`

const MINE = (id: string): string =>
  `the person wrote ${id}: it stays as it is. Write yours, and relate it with CONTRADICTS when they disagree.`

const thingOf = (base: Base, end: string) =>
  Effect.flatMap(base.find(end), (id) => (id === null ? Effect.succeed(null) : base.thing(id)))

const whyNotChanged = (given: WrittenThing, before: Thing | null): string | null => {
  if (before === null) return `the base has no thing ${given.id}. Leave id out for a new one.`
  if (before.proof.by === "me") return MINE(before.id)
  if (before.type !== given.type) return `${given.id} is of the type ${before.type}, which stays.`
  return null
}

/** Why Claude does not remove what `id` names: only what it wrote goes, with what it related to it. */
const whyNotRemoved = (
  id: string,
  thing: Thing | null,
  going: ReadonlyArray<TitledRelation>,
): string | null => {
  if (thing === null) {
    const one = going.find(({ relation }) => relation.id === id)
    if (one === undefined) return `the base has no thing and no relation ${id}.`
    return one.relation.proof.by === "claude"
      ? null
      : `the person wrote the relation ${id}: it stays.`
  }
  if (thing.proof.by === "me") return MINE(id)
  if (thing.proof.by === "tool") return `${id} comes from the person's tools: it stays.`
  const mine = going.find(
    ({ relation }) => [relation.from, relation.to].includes(id) && relation.proof.by !== "claude",
  )
  return mine === undefined
    ? null
    : `the person related ${id} to something (${mine.relation.id}): it stays.`
}

/**
 * The thing as it will be: what the call leaves out of one that is there stays as it was. What it
 * holds in a field the ontology no longer has is not said here: the base keeps it, for me to see to.
 */
const thingWritten = (
  ontology: Ontology,
  given: WrittenThing,
  before: Thing | null,
): ThingWrite => {
  const specs = typeNamed(ontology, given.type)?.fields ?? []
  const kept: Record<string, Value> = {}
  for (const { name } of specs) {
    const value = before?.fields[name]
    if (value !== undefined) kept[name] = value
  }
  return {
    id: before?.id ?? null,
    as: given.as ?? null,
    type: given.type,
    title: given.title.trim(),
    text: given.text ?? before?.text ?? null,
    summary: given.summary ?? before?.summary ?? null,
    fields: { ...kept, ...given.fields },
    quote: given.quote,
  }
}

const isSameTitle = (a: { readonly title: string }, b: { readonly title: string }): boolean =>
  foldTitle(a.title) === foldTitle(b.title)

/** What a new thing is compared by: its title first, then what it says. */
const closeText = ({ title, summary, text }: ThingWrite): string =>
  [title, summary ?? text ?? ""].filter((one) => one !== "").join("\n")

/** A thing of the base, else a target of my tools the ontology has a type for. */
const resolveEnd = (parts: {
  readonly text: string
  readonly ontology: Ontology
  readonly base: Base
  readonly catalog: Catalog["Service"]
  readonly read: <A>(effect: Effect.Effect<A, Refused>) => Effect.Effect<A, NotPlanned>
}): Effect.Effect<NamedEnd | string, NotPlanned> =>
  Effect.gen(function* () {
    const { text, ontology, base, catalog, read } = parts
    const thing = yield* read(thingOf(base, text))
    if (thing !== null) return { end: { id: thing.id }, type: thing.type, title: thing.title }
    const key = parseTargetKey(text)
    const targets =
      key !== null && typeOfKind(ontology, key.kind) !== undefined
        ? yield* catalog.resolve(key).pipe(
            Effect.map((target) => [target]),
            Effect.orElseSucceed(() => []),
          )
        : yield* catalog.parse(text)
    const known = new Map(
      targets.flatMap((target) => {
        const type = typeOfKind(ontology, target.ref.kind)
        return type === undefined ? [] : [[targetKey(target.ref), { target, type }] as const]
      }),
    )
    const [first, ...others] = known.values()
    if (first === undefined) {
      return `nothing is « ${text} », neither in the base nor in the person's tools of the ontology. A new thing of this call is named by its \`as\` ($1).`
    }
    if (others.length > 0) {
      return `« ${text} » is several things: name one of ${[...known.keys()].join(", ")}.`
    }
    return {
      end: { ref: first.target.ref },
      type: first.type.name,
      title: titleOf(first.target),
    }
  })
