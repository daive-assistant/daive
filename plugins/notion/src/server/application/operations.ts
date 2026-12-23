import {
  isLabelledRef,
  type LabelledRef,
  literal,
  type OperationPreview,
  type Refused,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { Catalog, OperationFailed } from "@daive/sdk/server"
import { Effect, type Scope } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import {
  type Follow,
  idOf,
  PAGE_KIND,
  type Person,
  type PropertyInfo,
  type PropertyValue,
  pageLabelOf,
  parsePage,
} from "../../shared/index.ts"
import { type InertText, inertOf, sameName, tellApart } from "../domain/inert.ts"
import { aboutLine, isSameValue } from "../domain/places.ts"
import { namesForModel, textOfValue, writableOf } from "../domain/properties.ts"
import type { Parent } from "../domain/writes.ts"
import { type Follows, isDatabase } from "./follows.ts"
import type { PageRead, Pages } from "./pages.ts"
import type { Shown } from "./shown.ts"
import type { HeldPage, Sources } from "./sources.ts"
import {
  type NewPage,
  type PropertyChange,
  placeAfter,
  replacementProblem,
  threadOf,
  type WriteFailed,
  type Writer,
} from "./writer.ts"
import { operationFailedOf, writeFunction } from "./writes.ts"

/**
 * The five writes Claude may propose, operations of the kind `page`, each made by `writeFunction`:
 * `edit_page` (`old`, `new`), `add_to_page` (`text`, `after`), `create_page` (`in`, `title`,
 * `properties`, `text`, `about`; no target; without `in`, a note in my notes database),
 * `set_properties` (`properties`, by name) and `comment_page` (`body`, `discussion`).
 *
 * Each takes `notify`: the people I asked to notify, and only those, by their name, or by their id
 * when several have it; its description tells Claude to leave it empty unless I asked. Claude's text goes through `inertOf` once, for the
 * card, and what leaves is what the card showed (`carded`). The card says who is notified, who was
 * made plain text, that followers and automations may still be told, and that a page is locked.
 *
 * What each checks before its card (the text to replace, the heading, the thread, the values), the
 * writer checks again on the page as it is when the write leaves.
 */

type Facts = OperationPreview["facts"]
type Input = Readonly<Record<string, Value>>

/** A write ready to leave, and what its card shows of it. */
interface Card<P> {
  readonly leaves: P
  readonly text: string | null
  readonly facts: Facts
}

/** How many cards of one operation are remembered: those still waiting are the last ones. */
const CARDS_AT_MOST = 100

const refused = (message: Text, reason: string) =>
  new OperationFailed({ message, reason: `${reason} Nothing was written. Do not retry as it is.` })

/** Why a page could not be read for a card. */
const unread = (error: Refused) =>
  refused(error.message, "The page could not be read, so nothing could be shown to the person.")

const orRefused = <A>(effect: Effect.Effect<A, WriteFailed>) =>
  Effect.mapError(effect, operationFailedOf)

/**
 * The card and the run of a write: what `plan` made for the card is kept, and exactly that leaves
 * (`send`) once I said yes, whatever Daive learned meanwhile. Without the card, nothing leaves.
 */
const carded = <E extends HeldPage | null, P>(
  plan: (page: E, input: Input) => Effect.Effect<Card<P>, OperationFailed>,
  send: (page: E, leaves: P) => Effect.Effect<Input, OperationFailed>,
) => {
  const cards = new Map<string, P>()
  const keyOf = (page: E, input: Input) => JSON.stringify([page?.page.id ?? null, input])
  return {
    preview: (page: E, input: Input) =>
      Effect.map(plan(page, input), ({ leaves, text, facts }) => {
        const key = keyOf(page, input)
        cards.delete(key)
        cards.set(key, leaves)
        for (const old of [...cards.keys()].slice(0, -CARDS_AT_MOST)) cards.delete(old)
        return { text, facts }
      }),
    run: (page: E, input: Input) =>
      Effect.suspend(() => {
        const leaves = cards.get(keyOf(page, input))
        return leaves === undefined
          ? Effect.fail(
              refused(
                M.text("write.cardGone"),
                "Daive no longer has the card the person said yes to.",
              ),
            )
          : send(page, leaves)
      }),
  }
}

// ——— The inputs ———

const textOf = (value: Value | undefined): string => (typeof value === "string" ? value : "")
const listOf = (value: Value | undefined): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((one) => typeof one === "string") : []

const NOTIFY = {
  name: "notify",
  type: { list: "string" },
  label: M.text("operation.notify"),
  help: M.text("operation.notify.help"),
  required: false,
} as const

/** What Claude reads of `notify` and of its text, in every description. */
const INERT =
  "Nobody is notified unless the person asked you to: then give their names in `notify` (the id of one whose name several have), and mention them. Any other mention becomes plain text, an image becomes a link, and a tag Notion reads as a block (a page, a database, a synced block) is escaped."

const ALWAYS =
  "The person confirms it at every call. Refused while they have not allowed writing to Notion, and on a page they have not shown, which names no target here: ask them to open it in Daive. Never retried: when Notion does not answer, read the page before calling again."

/** The properties to set, each by its name. */
const PROPERTIES = {
  list: {
    record: {
      name: "string",
      value: "string",
      values: { list: "string" },
      end: "string",
    },
    required: ["name"],
    about: {
      name: { description: "The name of the property, as read_page gives it." },
      value: {
        description:
          "Its one value: a text, a number, true or false, a date (YYYY-MM-DD, or with a time), the name of an option. Left out, with no `values`: the property is emptied.",
      },
      values: {
        description:
          "Its values when it takes several: names of options, names of people, or ids or addresses of pages. It replaces those there are.",
      },
      end: { description: "The end of a range of dates, `value` being its start." },
    },
  },
} as const

/** A property as Claude gives it. */
interface Given {
  readonly name: string
  readonly value: string | null
  readonly values: ReadonlyArray<string> | null
  readonly end: string | null
}

const givenOf = (value: Value | undefined): ReadonlyArray<Given> =>
  !Array.isArray(value)
    ? []
    : value.flatMap((one: Value) => {
        if (typeof one !== "object" || one === null || Array.isArray(one)) return []
        const { name, value, values, end } = one as Readonly<Record<string, Value>>
        return [
          {
            name: textOf(name).trim(),
            value: typeof value === "string" && value !== "" ? value : null,
            values: Array.isArray(values) ? listOf(values) : null,
            end: typeof end === "string" && end !== "" ? end : null,
          },
        ]
      })

/** What was given as the type of the property takes it: `writableOf` says when it does not. */
const valueGiven = (type: string, given: Given): Value => {
  const { value, values, end } = given
  if (values !== null) return value === null ? values : [value, ...values]
  if (value === null) return null
  switch (type) {
    case "number":
      return value.trim() === "" || Number.isNaN(Number(value)) ? value : Number(value)
    case "checkbox":
      return value === "true" ? true : value === "false" ? false : value
    case "date":
      return end === null ? value : { start: value, end }
    default:
      return value
  }
}

/** The one whose name is `name`: to the letter, else but for its capitals when only one is. */
const named = <A extends { readonly name: string }>(all: ReadonlyArray<A>, name: string) => {
  const wanted = name.trim()
  const exact = all.filter((one) => one.name === wanted)
  const [one, other] =
    exact.length > 0
      ? exact
      : all.filter((held) => held.name.toLowerCase() === wanted.toLowerCase())
  return other === undefined ? (one ?? null) : null
}

// ——— The card ———

/** A sentence alone: a fact without a value. */
const says = (label: Text): Facts[number] => ({ label, value: "" })

/** Everyone Notion knows here, and those I asked to notify. */
interface Who {
  readonly notify: ReadonlyArray<Person>
  readonly people: ReadonlyArray<Person>
}

/** `Notifies Ana, Bob`: those of one name told apart. */
const notifies = (told: ReadonlyArray<Person>, { people }: Who): Facts[number] =>
  says(M.text("write.notifies", { names: told.map((one) => tellApart(one, people)).join(", ") }))

/** A value of a property for a card, the people of one name told apart; `Empty` for none. */
const valueShown = (value: PropertyValue | null, { people }: Who): string => {
  if (value === null) return "Empty"
  const told =
    value._tag === "People"
      ? { ...value, people: value.people.map((one) => ({ ...one, name: tellApart(one, people) })) }
      : value
  return textOfValue(told) || "Empty"
}

const factsOfInert = (inert: InertText, who: Who): Facts => {
  const { plain, escaped, images } = inert
  const told = inert.notifies
  const names = plain.join(", ")
  return [
    ...(told.length === 0 ? [] : [notifies(told, who)]),
    ...(plain.length === 0
      ? []
      : [
          says(
            M.text(told.length === 0 ? "write.madePlain" : "write.othersPlain", {
              names,
              count: plain.length,
            }),
          ),
        ]),
    ...(escaped === 0 ? [] : [says(M.text("write.escaped", { count: escaped }))]),
    ...(images === 0 ? [] : [says(M.text("write.images", { count: images }))]),
  ]
}

/** `page`: as Notion has it now, never as the copy had it. */
const locked = (page: { readonly locked: boolean }): Facts =>
  page.locked ? [says(M.text("write.locked"))] : []
const FOLLOWERS = says(M.text("write.followers"))
const AUTOMATIONS = says(M.text("write.automations"))

/** Claude's `text` as it leaves, the mentions of those I asked to notify alone kept. */
const inertFor = (
  { notify, people }: Who,
  text: string,
  more: { readonly old?: string; readonly comment?: boolean } = {},
): InertText => inertOf({ text, notify: notify.map((one) => one.id), people, ...more })

export const registerOperations = (parts: {
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly pages: Pages
  readonly writer: Writer
}): Effect.Effect<void, never, Catalog | Scope.Scope> =>
  Effect.gen(function* () {
    const { follows, shown, sources, pages, writer } = parts
    const catalog = yield* Catalog

    /** Those `notify` names, each one person Notion knows here, and everyone it knows. */
    const notifyOf = (input: Input): Effect.Effect<Who, OperationFailed> =>
      Effect.gen(function* () {
        const people = yield* sources.people
        const notify = new Map<string, Person>()
        for (const given of listOf(input.notify)) {
          const name = given.trim().replace(/^@/, "")
          const byId = people.filter((one) => one.id === idOf(name))
          const found = byId.length > 0 ? byId : people.filter((one) => sameName(one.name, name))
          const [person, other] = found
          if (person === undefined) {
            return yield* refused(
              M.text("write.unknownPerson", { name }),
              `Daive knows nobody named "${name}" in Notion.`,
            )
          }
          if (other !== undefined) {
            return yield* refused(
              M.text("write.namesakes", { name }),
              `Several people are named "${name}" in Notion: ask the person which one, then give their id in \`notify\` (${found.map((one) => one.id).join(", ")}).`,
            )
          }
          notify.set(person.id, person)
        }
        return { notify: [...notify.values()], people }
      })

    /** Refuses a write that would notify nobody of `notify`: a card never promises what is not. */
    const allTold = (who: Who, told: ReadonlyArray<Person>) =>
      Effect.gen(function* () {
        const missing = who.notify.find((one) => !told.some((is) => is.id === one.id))
        if (missing === undefined) return
        return yield* refused(
          M.text("write.notMentioned", { name: tellApart(missing, who.people) }),
          `${missing.id} is in \`notify\` but not newly mentioned, so they would not be notified. Mention them where the text names them: <mention url="user://${missing.id}" />.`,
        )
      })

    /**
     * Whether a write that names `added` in a property leaves silently: Notion tells all of them or
     * none, so that one I did not ask for refuses the write.
     */
    const isQuiet = (who: Who, added: ReadonlyArray<Person>) =>
      Effect.gen(function* () {
        if (who.notify.length === 0) return true
        const others = added.filter((is) => !who.notify.some((one) => is.id === one.id))
        if (others.length === 0) return false
        const names = others.map((one) => tellApart(one, who.people))
        return yield* refused(
          M.text("write.tellsOthers", { names: names.join(", ") }),
          `Notion would notify others too, whom the person did not ask to notify. Add them in another call, without \`notify\`:${namesForModel(names)}`,
        )
      })

    /** Claude's text as it leaves; refused when nothing is left of it. */
    const inertText = (
      input: Input,
      text: string,
      more: { readonly old?: string; readonly comment?: boolean } = {},
    ) =>
      Effect.gen(function* () {
        const who = yield* notifyOf(input)
        const inert = inertFor(who, text, more)
        yield* allTold(who, inert.notifies)
        return { ...inert, facts: factsOfInert(inert, who) }
      })

    const nothing = refused(M.text("write.nothing"), "There is nothing to write.")

    /** The page as Notion has it now, with its text and its comments. */
    const pageNow = (page: HeldPage): Effect.Effect<PageRead, OperationFailed> =>
      Effect.mapError(pages.read(page.page.id), unread)

    // ——— edit_page ———

    const editPage = writeFunction<HeldPage>(
      {
        id: "edit_page",
        label: M.text("operation.edit"),
        description: `Edit a page of Notion: the one place where \`old\` is becomes \`new\`. Read the page first (read_page) and quote \`old\` exactly as Notion writes it, tags included, long enough to be there once; an empty \`new\` removes it. ${INERT} A tag already in \`old\` may stay in \`new\` as it is. ${ALWAYS}`,
        inputs: [
          {
            name: "old",
            type: "markdown",
            label: M.text("operation.edit.old"),
            multiline: true,
          },
          {
            name: "new",
            type: "markdown",
            label: M.text("operation.edit.new"),
            multiline: true,
          },
          NOTIFY,
        ],
        outputs: [],
        ...carded<HeldPage, { readonly old: string; readonly new: string }>(
          (page, input) =>
            Effect.gen(function* () {
              const old = textOf(input.old)
              const inert = yield* inertText(input, textOf(input.new), { old })
              if (inert.text === old) return yield* nothing
              const now = yield* pageNow(page)
              const problem = replacementProblem(now.text.markdown, old, inert.text)
              if (problem !== null) return yield* operationFailedOf(problem)
              return {
                leaves: { old, new: inert.text },
                text: inert.text === "" ? null : inert.text,
                facts: [
                  { label: M.text("operation.edit.old"), value: old },
                  ...(inert.text === "" ? [says(M.text("write.removes"))] : []),
                  ...inert.facts,
                  ...locked(now.held),
                  FOLLOWERS,
                ],
              }
            }),
          (page, leaves) =>
            Effect.as(orRefused(writer.replace({ page: page.page.id, ...leaves })), {}),
        ),
      },
      writer,
    )

    // ——— add_to_page ———

    const addToPage = writeFunction<HeldPage>(
      {
        id: "add_to_page",
        label: M.text("operation.add"),
        description: `Add a text (Notion's Markdown) to a page of Notion: at its end, or just after the heading \`after\`, given by its title. ${INERT} ${ALWAYS}`,
        inputs: [
          {
            name: "text",
            type: "markdown",
            label: M.text("operation.add.text"),
            multiline: true,
          },
          {
            name: "after",
            type: "string",
            label: M.text("operation.add.after"),
            help: M.text("operation.add.after.help"),
            required: false,
          },
          NOTIFY,
        ],
        outputs: [],
        ...carded<HeldPage, { readonly text: string; readonly after: string | null }>(
          (page, input) =>
            Effect.gen(function* () {
              const after = textOf(input.after).trim() || null
              const inert = yield* inertText(input, textOf(input.text))
              if (inert.text.trim() === "") return yield* nothing
              const now = yield* pageNow(page)
              yield* orRefused(placeAfter(now.text.markdown, after))
              return {
                leaves: { text: inert.text, after },
                text: inert.text,
                facts: [
                  says(
                    after === null
                      ? M.text("write.where.end")
                      : M.text("write.where.after", { heading: after }),
                  ),
                  ...inert.facts,
                  ...locked(now.held),
                  FOLLOWERS,
                ],
              }
            }),
          (page, leaves) =>
            Effect.as(orRefused(writer.insert({ page: page.page.id, ...leaves })), {}),
        ),
      },
      writer,
    )

    // ——— comment_page ———

    const commentPage = writeFunction<HeldPage>(
      {
        id: "comment_page",
        label: M.text("operation.comment"),
        description: `Comment on a page of Notion, or answer one of its open threads (\`discussion\`, as read_page gives it). ${INERT} ${ALWAYS}`,
        inputs: [
          {
            name: "body",
            type: "markdown",
            label: M.text("operation.comment.body"),
            multiline: true,
          },
          {
            name: "discussion",
            type: "string",
            label: M.text("operation.comment.discussion"),
            help: M.text("operation.comment.discussion.help"),
            required: false,
          },
          NOTIFY,
        ],
        outputs: [],
        ...carded<HeldPage, { readonly text: string; readonly discussion: string | null }>(
          (page, input) =>
            Effect.gen(function* () {
              const wanted = textOf(input.discussion).trim() || null
              const inert = yield* inertText(input, textOf(input.body), { comment: true })
              if (inert.text.trim() === "") return yield* nothing
              const now = yield* pageNow(page)
              const discussion = yield* orRefused(threadOf(now.text.comments, wanted))
              return {
                leaves: { text: inert.text, discussion },
                text: inert.text,
                facts: [
                  says(M.text(discussion === null ? "write.where.page" : "write.where.thread")),
                  ...inert.facts,
                  ...locked(now.held),
                  FOLLOWERS,
                ],
              }
            }),
          (page, leaves) =>
            Effect.as(orRefused(writer.comment({ page: page.page.id, ...leaves })), {}),
        ),
      },
      writer,
    )

    // ——— The properties ———

    /** What `input.properties` sets, checked against the database and what is there now. */
    const changesOf = (
      input: Input,
      known: {
        readonly properties: ReadonlyArray<PropertyInfo>
        readonly now: (property: PropertyInfo) => PropertyChange["before"]
        readonly people: ReadonlyArray<Person>
      },
    ) =>
      Effect.gen(function* () {
        const changes = new Map<string, PropertyChange>()
        for (const given of givenOf(input.properties)) {
          const property = named(known.properties, given.name)
          if (property === null) {
            return yield* refused(
              M.text("write.unknownProperty", { property: given.name }),
              `The database has no one property "${given.name}". It has:${namesForModel(known.properties.map(({ name }) => name))}`,
            )
          }
          const before = known.now(property)
          const written = writableOf(property, valueGiven(property.type, given), {
            now: before,
            people: known.people,
          })
          if (written._tag === "Refused") {
            return yield* new OperationFailed({
              message: written.message,
              reason: `${written.reason} Do not retry as it is.`,
            })
          }
          changes.set(property.id, {
            property,
            before,
            after: written.value,
            sent: written.sent,
          })
        }
        return [...changes.values()]
      })

    /** The people the changes add to a property: who Notion tells, unless it is silent. */
    const addedBy = (changes: ReadonlyArray<PropertyChange>): ReadonlyArray<Person> =>
      changes.flatMap(({ before, after }) => {
        if (after._tag !== "People") return []
        const were = before?._tag === "People" ? before.people.map((one) => one.id) : []
        return after.people.filter((one) => !were.includes(one.id))
      })

    const setProperties = writeFunction<HeldPage>(
      {
        id: "set_properties",
        label: M.text("operation.set"),
        description: `Set properties of a page of Notion, each by its name. An option the property does not have is refused, with the list: Daive never creates one. Refused when a value changed in Notion since the person was asked. Nobody is notified unless the person asked you to: then give in \`notify\` the names of those you add to a property. ${ALWAYS}`,
        inputs: [
          { name: "properties", type: PROPERTIES, label: M.text("operation.set.values") },
          NOTIFY,
        ],
        outputs: [],
        ...carded<
          HeldPage,
          { readonly changes: ReadonlyArray<PropertyChange>; readonly quiet: boolean }
        >(
          (page, input) =>
            Effect.gen(function* () {
              const who = yield* notifyOf(input)
              const now = yield* orRefused(writer.valuesOf(page.page.id))
              const { database, properties } = now
              const all = yield* changesOf(input, {
                // A page alone has a title, and nothing else.
                properties: database?.properties ?? [
                  { id: "title", name: "title", type: "title", options: [] },
                ],
                now: (property) => properties[property.id] ?? null,
                people: who.people,
              })
              const changes = all.filter(({ before, after }) => !isSameValue(before, after))
              if (changes.length === 0) return yield* nothing
              const added = addedBy(changes)
              yield* allTold(who, added)
              const quiet = yield* isQuiet(who, added)
              return {
                leaves: { changes, quiet },
                text: null,
                facts: [
                  ...changes.map(({ property, before, after }) => ({
                    label: literal(property.name),
                    value: `${valueShown(before, who)} → ${valueShown(after, who)}`,
                  })),
                  ...(quiet ? [] : [notifies(added, who), FOLLOWERS]),
                  ...(database === null ? [] : [AUTOMATIONS]),
                  ...locked(now),
                ],
              }
            }),
          (page, leaves) =>
            Effect.as(orRefused(writer.setProperties({ page: page.page.id, ...leaves })), {}),
        ),
      },
      writer,
    )

    // ——— create_page ———

    /** Where a new page goes: `in`, else my notes. */
    const placeOf = (wanted: string) =>
      Effect.gen(function* () {
        const databases = follows.all().filter(isDatabase)
        const into = (follow: Follow & { readonly what: { readonly source: string } }) => ({
          parent: { _tag: "Source", source: follow.what.source } as Parent,
          where: M.text("write.where.in", { name: follow.name }),
        })
        if (wanted === "") {
          const notes = follows.notes()
          if (notes === null) {
            return yield* refused(
              M.text("write.noNotes"),
              "The person has not chosen a database for their notes: ask them to, or give `in`.",
            )
          }
          return { ...into(notes), note: true }
        }
        const id = parsePage(wanted)
        const follow =
          named(databases, wanted) ??
          (yield* Effect.filter(databases, (one) =>
            Effect.map(
              sources.database(one.what.source),
              (held) => id !== null && (held?.database === id || held?.id === id),
            ),
          ))[0]
        if (follow !== undefined) return { ...into(follow), note: false }
        const page = shown.find(wanted)
        if (page !== null && shown.has(page)) {
          const held = yield* sources.held(page)
          const name = held === null ? wanted : pageLabelOf(held.page)
          return {
            parent: { _tag: "Page", page } as Parent,
            where: M.text("write.where.under", { name }),
            note: false,
          }
        }
        return yield* refused(
          M.text("write.badPlace"),
          `\`in\` names neither a database the person follows (${databases.map(({ name }) => name).join(", ") || "none"}) nor a page they have shown. Ask them to follow it, or to open it in Daive.`,
        )
      })

    /** The line about what the page is about, with its address where its source says one. */
    const aboutOf = (about: LabelledRef) =>
      catalog.resolve({ kind: about.kind, id: about.id }).pipe(
        Effect.map(({ url }) => url),
        Effect.orElseSucceed(() => null),
        Effect.map((url) => aboutLine({ label: about.label, url })),
      )

    const createPage = writeFunction<null>(
      {
        id: "create_page",
        targetless: true,
        label: M.text("operation.create"),
        description: `Create a page in Notion: a row of a database the person follows, or a page under one they have shown (\`in\`: the name of the database, or the key or address of the page). Without \`in\`, it is a note in the person's own notes: write one only when they ask for it, never offer nor propose one yourself. ${INERT} ${ALWAYS}`,
        inputs: [
          {
            name: "in",
            type: "string",
            label: M.text("operation.create.in"),
            help: M.text("operation.create.in.help"),
            required: false,
          },
          { name: "title", type: "string", label: M.text("operation.create.title") },
          {
            name: "properties",
            type: PROPERTIES,
            label: M.text("operation.create.properties"),
            help: M.text("operation.create.properties.help"),
            required: false,
          },
          {
            name: "text",
            type: "markdown",
            label: M.text("operation.create.text"),
            required: false,
            default: "",
            multiline: true,
          },
          {
            name: "about",
            type: { target: "*" },
            label: M.text("operation.create.about"),
            help: M.text("operation.create.about.help"),
            required: false,
          },
          NOTIFY,
        ],
        outputs: [
          {
            name: "page",
            type: { target: PAGE_KIND },
            label: M.text("operation.create.page"),
            description: "The page created.",
          },
          {
            name: "address",
            type: "url",
            label: M.text("operation.create.address"),
            description: "Its address in Notion.",
          },
        ],
        ...carded<null, NewPage>(
          (_none, input) =>
            Effect.gen(function* () {
              const title = textOf(input.title).replace(/\s+/g, " ").trim()
              if (title === "") {
                return yield* refused(M.text("write.noTitle"), "The page needs a title.")
              }
              const { parent, where, note } = yield* placeOf(textOf(input.in).trim())
              const who = yield* notifyOf(input)
              const given = givenOf(input.properties)
              const database =
                parent._tag === "Source" && given.length > 0
                  ? yield* orRefused(writer.databaseOf(parent.source))
                  : null
              // Its title is `title`'s alone.
              const settable = (database?.properties ?? []).filter(({ type }) => type !== "title")
              const changes = (yield* changesOf(input, {
                properties: settable,
                now: () => null,
                people: who.people,
              })).filter(({ after }) => !isSameValue(null, after))
              const inert = inertFor(who, textOf(input.text).trim())
              const added = addedBy(changes)
              const told = [
                ...new Map([...inert.notifies, ...added].map((one) => [one.id, one])).values(),
              ]
              yield* allTold(who, told)
              const quiet = yield* isQuiet(who, added)
              const about = input.about ?? null
              const line = about !== null && isLabelledRef(about) ? yield* aboutOf(about) : ""
              const text = [inert.text, line].filter((part) => part !== "").join("\n\n")
              return {
                leaves: {
                  parent,
                  title,
                  properties: Object.fromEntries(
                    changes.map(({ property, sent }) => [property.id, sent]),
                  ),
                  text,
                  quiet,
                  as: "page",
                },
                text: text === "" ? null : text,
                facts: [
                  ...(note ? [says(M.text("operation.create.note"))] : []),
                  says(where),
                  { label: M.text("operation.create.title"), value: title },
                  ...changes.map(({ property, after }) => ({
                    label: literal(property.name),
                    value: valueShown(after, who),
                  })),
                  ...factsOfInert({ ...inert, notifies: quiet ? [] : told }, who),
                  ...(parent._tag === "Source" ? [AUTOMATIONS] : [FOLLOWERS]),
                ],
              }
            }),
          (_none, page) =>
            Effect.map(orRefused(writer.create(page)), ({ id, url }) => ({
              page: { kind: PAGE_KIND, id, label: pageLabelOf({ key: null, title: page.title }) },
              address: url,
            })),
        ),
      },
      writer,
    )

    for (const one of [editPage, addToPage, commentPage, setProperties]) {
      yield* catalog.registerOperation(one)
    }
    yield* catalog.registerOperation(createPage)
  })
