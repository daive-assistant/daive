import { fenceUntrusted, type Text, type Value } from "@daive/sdk/contracts"
import { NotionMessages as M } from "../../messages.ts"
import {
  type DatabaseInfo,
  GROUPS,
  type Group,
  type Person,
  type PropertyInfo,
  type PropertyOption,
  type PropertyValue,
  parsePage,
} from "../../shared/index.ts"
import { numberOf, plainOf, type Raw, rawOf, rawsOf, stringOf } from "./raw.ts"

/** The properties of Notion, read and written. Pure. */

/** How many people Notion gives of a property: past it, it may leave some out without a word. */
const PEOPLE_GIVEN = 25

/** The name of a choice; `null` for none. */
const nameOf = (value: unknown): string | null => stringOf(rawOf(value)?.name)

/** Someone, as Notion names them: their name is empty when Notion does not give it. */
const personOf = (raw: Raw): Person | null => {
  const id = stringOf(raw.id)
  return id === null ? null : { id, name: stringOf(raw.name) ?? "" }
}

/**
 * The people of a property. A group, or a bot, is nobody Daive may write to: it is left out, and
 * the list said to be a part, so that it is never written without them.
 */
const peopleOf = (value: unknown): PropertyValue => {
  const given = Array.isArray(value) ? value : []
  const people = rawsOf(value)
    .filter((raw) => raw.object !== "group" && raw.type !== "bot")
    .map(personOf)
    .filter((person) => person !== null)
  return {
    _tag: "People",
    people,
    more: people.length < given.length || given.length >= PEOPLE_GIVEN,
  }
}

const dateOf = (value: unknown): PropertyValue => {
  const raw = rawOf(value)
  return { _tag: "Date", start: stringOf(raw?.start), end: stringOf(raw?.end) }
}

const uniqueIdOf = (value: unknown): string => {
  const raw = rawOf(value)
  const number = numberOf(raw?.number)
  if (number === null) return ""
  const prefix = stringOf(raw?.prefix) ?? ""
  return prefix === "" ? String(number) : `${prefix}-${number}`
}

/** What Daive only reads, in words. */
const otherOf = (type: string, value: unknown): string => {
  const raw = rawOf(value)
  switch (type) {
    // Their result is a value of its own: `{ type, [type]: … }`.
    case "formula":
    case "rollup":
      return raw === null ? "" : textOfTyped(raw)
    case "array":
      return rawsOf(value)
        .map(textOfTyped)
        .filter((text) => text !== "")
        .join(", ")
    case "string":
    case "created_time":
    case "last_edited_time":
      return stringOf(value) ?? ""
    case "boolean":
      return typeof value === "boolean" ? textOfValue({ _tag: "Checkbox", checked: value }) : ""
    case "files":
      return rawsOf(value)
        .map((file) => stringOf(file.name) ?? "")
        .filter((name) => name !== "")
        .join(", ")
    case "created_by":
    case "last_edited_by":
    case "place":
      return stringOf(raw?.name) ?? ""
    case "verification":
      return stringOf(raw?.state) ?? ""
    default:
      return ""
  }
}

const textOfTyped = (raw: Raw): string => {
  const value = propertyValueOf(raw, null)
  return value === null ? "" : textOfValue(value)
}

/**
 * A property of a page as Notion's API gives it (`{ id, type, [type]: … }`); `null` when it is
 * not one. `info` gives a status its group.
 */
export const propertyValueOf = (raw: unknown, info: PropertyInfo | null): PropertyValue | null => {
  const property = rawOf(raw)
  const type = stringOf(property?.type)
  if (property === null || type === null || !(type in property)) return null
  const value = property[type]
  switch (type) {
    case "title":
    case "rich_text":
      return { _tag: "Text", text: plainOf(value) }
    case "url":
    case "email":
    case "phone_number":
      return { _tag: "Text", text: stringOf(value) ?? "" }
    case "unique_id":
      return { _tag: "Text", text: uniqueIdOf(value) }
    case "number":
      return { _tag: "Number", number: numberOf(value) }
    case "checkbox":
      return { _tag: "Checkbox", checked: value === true }
    case "select": {
      const name = nameOf(value)
      return { _tag: "Options", options: name === null ? [] : [name] }
    }
    case "multi_select":
      return {
        _tag: "Options",
        options: rawsOf(value)
          .map(nameOf)
          .filter((name) => name !== null),
      }
    case "status": {
      const name = nameOf(value)
      const group = info?.options.find((option) => option.name === name)?.group ?? null
      return { _tag: "Status", name, group }
    }
    case "date":
      return dateOf(value)
    case "people":
      return peopleOf(value)
    case "relation":
      return {
        _tag: "Relation",
        pages: rawsOf(value)
          .map((page) => stringOf(page.id))
          .filter((id) => id !== null),
        more: property.has_more === true,
      }
    default:
      return { _tag: "Other", text: otherOf(type, value) }
  }
}

/** Notion's own names of its three groups, which come in the order of `GROUPS`. */
const GROUP_NAMES: Readonly<Record<string, Group>> = {
  "to-do": "todo",
  "to do": "todo",
  "in progress": "doing",
  complete: "done",
}

const optionsOf = (type: string, config: Raw | null): ReadonlyArray<PropertyOption> => {
  if (type !== "status" && type !== "select" && type !== "multi_select") return []
  const groups = new Map<string, Group>()
  for (const [index, group] of rawsOf(config?.groups).entries()) {
    const stands = GROUP_NAMES[(stringOf(group.name) ?? "").toLowerCase()] ?? GROUPS[index]
    if (stands === undefined || !Array.isArray(group.option_ids)) continue
    for (const id of group.option_ids) if (typeof id === "string") groups.set(id, stands)
  }
  return rawsOf(config?.options).flatMap((option) => {
    const name = stringOf(option.name)
    return name === null ? [] : [{ name, group: groups.get(stringOf(option.id) ?? "") ?? null }]
  })
}

/** A source as Notion's API gives it (`GET /v1/data_sources/{id}`); `null` when it is not one. */
export const databaseInfoOf = (raw: unknown): DatabaseInfo | null => {
  const source = rawOf(raw)
  const id = stringOf(source?.id)
  const properties = rawOf(source?.properties)
  if (source === null || id === null || properties === null) return null
  return {
    id,
    database: stringOf(rawOf(source.parent)?.database_id),
    title: plainOf(source.title),
    url: stringOf(source.url) ?? "",
    properties: rawsOf(Object.values(properties)).flatMap((property) => {
      const [own, name, type] = [property.id, property.name, property.type].map(stringOf)
      return own == null || name == null || type == null
        ? []
        : [{ id: own, name, type, options: optionsOf(type, rawOf(property[type])) }]
    }),
  }
}

const andOthers = (text: string, more: boolean): string =>
  !more ? text : text === "" ? "Others" : `${text} and others`

/** A value in words, for a card, for a model and for a list: `""` when it is empty. */
export const textOfValue = (value: PropertyValue): string => {
  switch (value._tag) {
    case "Text":
    case "Other":
      return value.text
    case "Number":
      return value.number === null ? "" : String(value.number)
    case "Checkbox":
      return value.checked ? "Yes" : "No"
    case "Options":
      return value.options.join(", ")
    case "Status":
      return value.name ?? ""
    case "Date":
      if (value.start === null) return ""
      return value.end === null ? value.start : `${value.start} to ${value.end}`
    case "People":
      return andOthers(
        value.people.map((person) => (person.name === "" ? person.id : person.name)).join(", "),
        value.more,
      )
    case "Relation": {
      const count = value.pages.length
      return andOthers(count === 0 ? "" : count === 1 ? "1 page" : `${count} pages`, value.more)
    }
  }
}

// ——— Writing ———

/**
 * A value to write, as Notion takes it (`sent`, under the property's id) and as a card shows it; or
 * why it is not one, in my words and in English for the model, with the options there are.
 */
export type Writable =
  | { readonly _tag: "Value"; readonly value: PropertyValue; readonly sent: unknown }
  | { readonly _tag: "Refused"; readonly message: Text; readonly reason: string }

/** Notion's limits: the characters of one piece of text, the pieces and the items of a list. */
const PIECE = 2000
const ITEMS = 100
const EMAIL = 200

/** The most characters of a name in a list for a model. */
const NAME_FOR_MODEL = 100

/**
 * Names someone wrote in Notion (properties, options, people), one per line, for a model: data to
 * pick from, never a sentence of Daive's. On lines of its own.
 */
export const namesForModel = (names: ReadonlyArray<string>): string => {
  const lines = names.map((name) => {
    const line = name.replace(/\s+/g, " ").trim()
    return line.length > NAME_FOR_MODEL ? `${line.slice(0, NAME_FOR_MODEL)}…` : line
  })
  return `\n${fenceUntrusted(lines.join("\n") || "(none)", "team")}\n`
}

const writes = (value: PropertyValue, sent: unknown): Writable => ({ _tag: "Value", value, sent })

const refused = (message: Text, reason: string): Writable => ({
  _tag: "Refused",
  message,
  reason: `${reason} Nothing was written.`,
})

/** The pieces of a text, none of which cuts a character in two. */
const piecesOf = (text: string): ReadonlyArray<string> => {
  const pieces: Array<string> = []
  for (let at = 0; at < text.length; ) {
    const cut = at + PIECE
    const high = text.charCodeAt(cut - 1)
    const end = cut < text.length && high >= 0xd800 && high <= 0xdbff ? cut - 1 : cut
    pieces.push(text.slice(at, end))
    at = end
  }
  return pieces
}

/** The one whose name is `name`, to the letter, else but for its capitals when only one is. */
const named = <A extends { readonly name: string }>(
  all: ReadonlyArray<A>,
  name: string,
): ReadonlyArray<A> => {
  const wanted = name.trim()
  const exact = all.filter((one) => one.name === wanted)
  return exact.length > 0
    ? exact
    : all.filter((one) => one.name.toLowerCase() === wanted.toLowerCase())
}

/** A list of texts, a text alone being a list of one; `null` when it is not one. */
const textsOf = (input: Value): ReadonlyArray<string> | null => {
  if (typeof input === "string") return [input]
  if (!Array.isArray(input)) return null
  const texts = input.filter((one) => typeof one === "string")
  return texts.length === input.length ? texts : null
}

const DAY = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/

const isDate = (text: string): boolean => {
  if (!DAY.test(text) || Number.isNaN(Date.parse(text))) return false
  // `2026-02-31` is read as a day of March.
  const day = text.slice(0, 10)
  return new Date(`${day}T00:00:00Z`).toISOString().startsWith(day)
}

const isWebAddress = (text: string): boolean =>
  /^https?:\/\//i.test(text) && URL.canParse(text) && text.length <= PIECE

/**
 * `input`, what Claude gave for the property `info`, as a value to write; `null` empties it. An
 * option the property does not have is refused, with the list: Daive creates none. So are a
 * property Daive only reads, a value `now` of which Notion gave a part only, and a person not among
 * `people`, named by their name or their id.
 */
export const writableOf = (
  info: PropertyInfo,
  input: Value,
  known: {
    readonly now: PropertyValue | null
    readonly people: ReadonlyArray<Person>
  },
): Writable => {
  const property = info.name
  const { type, options } = info
  const { now, people } = known
  const bad = (expected: string) =>
    refused(
      M.text("write.badValue", { property }),
      `The value given is not one of ${property}: it takes ${expected}.`,
    )
  const unknownOption = (value: string) => {
    const names = options.map((option) => option.name)
    return refused(
      M.text("write.unknownOption", { property, value, options: names.join(", ") }),
      `${property} has no option "${value}", and Daive creates none. Its options:${namesForModel(names)}`,
    )
  }

  switch (type) {
    case "title":
    case "rich_text": {
      const text = input === null && type === "rich_text" ? "" : input
      if (typeof text !== "string" || (type === "title" && text.trim() === "")) return bad("a text")
      const pieces = piecesOf(text)
      if (pieces.length > ITEMS) return bad(`a text of ${PIECE * ITEMS} characters at most`)
      return writes(
        { _tag: "Text", text },
        { [type]: pieces.map((content) => ({ type: "text", text: { content } })) },
      )
    }
    case "url":
    case "email":
    case "phone_number": {
      const text = input === null ? "" : typeof input === "string" ? input.trim() : null
      if (text === null) return bad("a text")
      if (type === "url" && text !== "" && !isWebAddress(text)) return bad("an http(s) address")
      if (type === "email" && text !== "" && !/^[^\s@]+@[^\s@]+$/.test(text)) return bad("an email")
      if (type !== "url" && text.length > EMAIL) return bad(`${EMAIL} characters at most`)
      return writes({ _tag: "Text", text }, { [type]: text === "" ? null : text })
    }
    case "number":
      if (input !== null && numberOf(input) === null) return bad("a number")
      return writes({ _tag: "Number", number: numberOf(input) }, { number: input })
    case "checkbox":
      if (typeof input !== "boolean") return bad("true or false")
      return writes({ _tag: "Checkbox", checked: input }, { checkbox: input })
    case "select":
    case "status": {
      const empty: PropertyValue =
        type === "select"
          ? { _tag: "Options", options: [] }
          : { _tag: "Status", name: null, group: null }
      if (input === null) return writes(empty, { [type]: null })
      if (typeof input !== "string") return bad("the name of one option")
      const [option, other] = named(options, input)
      if (option === undefined || other !== undefined) return unknownOption(input)
      const { name, group } = option
      return writes(
        type === "select" ? { _tag: "Options", options: [name] } : { _tag: "Status", name, group },
        { [type]: { name } },
      )
    }
    case "multi_select": {
      const names = input === null ? [] : textsOf(input)
      if (names === null) return bad("a list of names of options")
      const chosen = new Set<string>()
      for (const name of names) {
        const [option, other] = named(options, name)
        if (option === undefined || other !== undefined) return unknownOption(name)
        chosen.add(option.name)
      }
      if (chosen.size > ITEMS) return bad(`${ITEMS} options at most`)
      return writes(
        { _tag: "Options", options: [...chosen] },
        { multi_select: [...chosen].map((name) => ({ name })) },
      )
    }
    case "date": {
      if (input === null) {
        return writes({ _tag: "Date", start: null, end: null }, { date: null })
      }
      const range = typeof input === "string" ? { start: input } : rawOf(input)
      const start = stringOf(range?.start)
      const end = range?.end ?? null
      if (
        start === null ||
        !isDate(start) ||
        (end !== null && (typeof end !== "string" || !isDate(end))) ||
        (end !== null && Date.parse(end) < Date.parse(start))
      ) {
        return bad('a date (YYYY-MM-DD, or with a time), or { "start", "end" }')
      }
      return writes({ _tag: "Date", start, end }, { date: { start, end } })
    }
    case "people":
    case "relation": {
      if ((now?._tag === "People" || now?._tag === "Relation") && now.more) {
        return refused(
          M.text("write.partialList", { property }),
          `Notion gave only a part of ${property}, so Daive never changes it.`,
        )
      }
      const given = input === null ? [] : textsOf(input)
      if (type === "relation") {
        const pages = new Set<string>()
        for (const one of given ?? [""]) {
          const page = parsePage(one)
          if (page === null) return bad("a list of pages, by their id or their address")
          pages.add(page)
        }
        if (pages.size > ITEMS) return bad(`${ITEMS} pages at most`)
        return writes(
          { _tag: "Relation", pages: [...pages], more: false },
          { relation: [...pages].map((id) => ({ id })) },
        )
      }
      if (given === null) return bad("a list of people, by their name")
      const chosen = new Map<string, Person>()
      for (const one of given) {
        const name = one.trim().replace(/^@/, "")
        const byId = people.filter((person) => person.id === name)
        const [person, other] = byId.length > 0 || name === "" ? byId : named(people, name)
        if (person === undefined) {
          return refused(
            M.text("write.unknownPerson", { name }),
            `Daive knows nobody named "${name}" in Notion.`,
          )
        }
        if (other !== undefined && other.id !== person.id) {
          return bad(`one id for "${name}", the name of several people`)
        }
        chosen.set(person.id, person)
      }
      if (chosen.size > ITEMS) return bad(`${ITEMS} people at most`)
      return writes(
        { _tag: "People", people: [...chosen.values()], more: false },
        { people: [...chosen.keys()].map((id) => ({ object: "user", id })) },
      )
    }
    default:
      return refused(
        M.text("write.readOnlyProperty", { property }),
        `Daive only reads ${property} (${type}).`,
      )
  }
}
