import type { FakePage, FakeProperty } from "./state.ts"

/**
 * The filter of a question to a source, read as Notion reads it: a condition on a property (by id
 * or name) or on a date of the page, or `and` / `or` of them, two levels at most. What it does not
 * know is refused, so that nothing is left out in silence.
 */

/** A filter Notion would refuse. */
export class UnknownQuestion extends Error {}

export interface QuestionContext {
  readonly me: string
  readonly now: number
  readonly named: (name: string) => FakeProperty | undefined
}

type Test = (page: FakePage) => boolean

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const DAY = 86_400_000

/** How far a relative date goes, from now, in days. */
const RELATIVE: Readonly<Record<string, readonly [number, number]>> = {
  past_week: [-7, 0],
  past_month: [-30, 0],
  past_year: [-365, 0],
  this_week: [-3, 3],
  next_week: [0, 7],
  next_month: [0, 30],
  next_year: [0, 365],
}

const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0)

const dateTest = (op: string, expected: unknown, now: number) => (value: string | null) => {
  if (value === null) return false
  const at = Date.parse(value)
  const relative = RELATIVE[op]
  if (relative !== undefined) {
    return at >= now + (relative[0] - 1) * DAY && at <= now + relative[1] * DAY
  }
  const limit = Date.parse(String(expected))
  switch (op) {
    case "equals":
      return value.slice(0, 10) === String(expected).slice(0, 10)
    case "before":
      return at < limit
    case "after":
      return at > limit
    case "on_or_before":
      return at <= limit
    default:
      return at >= limit
  }
}

const DATE_OPERATORS = new Set([
  "equals",
  "before",
  "after",
  "on_or_before",
  "on_or_after",
  ...Object.keys(RELATIVE),
])

/** What each type is compared with. */
const OPERATORS: Readonly<Record<string, ReadonlyArray<string>>> = {
  title: ["equals", "does_not_equal", "contains", "does_not_contain", "starts_with", "ends_with"],
  status: ["equals", "does_not_equal", "group_equals", "group_does_not_equal"],
  select: ["equals", "does_not_equal"],
  multi_select: ["contains", "does_not_contain"],
  people: ["contains", "does_not_contain"],
  relation: ["contains", "does_not_contain"],
  number: ["equals", "does_not_equal", "greater_than", "less_than"],
  checkbox: ["equals", "does_not_equal"],
}
const operatorsOf = (type: string): ReadonlyArray<string> | undefined =>
  type === "rich_text" || type === "url"
    ? OPERATORS.title
    : type === "unique_id"
      ? OPERATORS.number
      : OPERATORS[type]

const compare = (op: string, value: unknown, expected: unknown): boolean => {
  const text = (one: unknown) => (typeof one === "string" ? one.toLowerCase() : "")
  const holds = () =>
    Array.isArray(value) ? value.includes(expected) : text(value).includes(text(expected))
  switch (op) {
    case "equals":
      return value === expected
    case "does_not_equal":
      return value !== expected
    case "contains":
      return holds()
    case "does_not_contain":
      return !holds()
    case "starts_with":
      return text(value).startsWith(text(expected))
    case "ends_with":
      return text(value).endsWith(text(expected))
    case "greater_than":
      return Number(value) > Number(expected)
    default:
      return Number(value) < Number(expected)
  }
}

/** The one operator of a condition, with what it compares to. */
const operatorOf = (condition: unknown): readonly [string, unknown] => {
  const [one, ...others] = Object.entries(record(condition))
  if (one === undefined || others.length > 0) {
    throw new UnknownQuestion("A condition should have one operator.")
  }
  return one
}

const propertyTest = (
  filter: Readonly<Record<string, unknown>>,
  context: QuestionContext,
): Test => {
  const { property: name, type: _type, ...rest } = filter
  const property = typeof name === "string" ? context.named(name) : undefined
  if (property === undefined) {
    throw new UnknownQuestion(`Could not find property with name or id: ${String(name)}`)
  }
  const [type, ...others] = Object.keys(rest)
  if (type === undefined || others.length > 0 || type !== property.type) {
    throw new UnknownQuestion(
      `database property ${property.type} does not match filter ${type ?? "nothing"}`,
    )
  }
  const [op, expected] = operatorOf(rest[type])
  const heldBy = (page: FakePage): unknown =>
    type === "title" ? `${page.title}${page.titleDate ?? ""}` : page.properties[property.id]
  if (op === "is_empty") return (page) => isEmpty(heldBy(page))
  if (op === "is_not_empty") return (page) => !isEmpty(heldBy(page))
  const unknown = new UnknownQuestion(`body.filter.${type}.${op} should be not present.`)
  if (type === "date" || type === "created_time") {
    if (!DATE_OPERATORS.has(op)) throw unknown
    const test = dateTest(op, expected, context.now)
    return (page) => {
      const start = type === "date" ? record(heldBy(page)).start : undefined
      return test(
        type === "created_time"
          ? new Date(page.createdAt).toISOString()
          : typeof start === "string"
            ? start
            : null,
      )
    }
  }
  if (operatorsOf(type)?.includes(op) !== true) throw unknown
  if (type === "status" || type === "select") {
    const group = op.startsWith("group_")
    const known = property.options?.some((one) => (group ? one.group : one.name) === expected)
    if (known !== true) {
      throw new UnknownQuestion(`${type} option "${String(expected)}" not found.`)
    }
    const groupOf = (value: unknown) => property.options?.find((one) => one.name === value)?.group
    return (page) =>
      compare(op.replace("group_", ""), group ? groupOf(heldBy(page)) : heldBy(page), expected)
  }
  const wanted = type === "people" && expected === "me" ? context.me : expected
  const isList = type === "people" || type === "relation" || type === "multi_select"
  // What a page holds when it was never filled.
  const empty = isList ? [] : type === "checkbox" ? false : undefined
  return (page) => compare(op, heldBy(page) ?? empty, wanted)
}

/** Whether a page passes `filter`; none passes them all. Throws what Notion would refuse. */
export const questionOf = (filter: unknown, context: QuestionContext, level = 0): Test => {
  if (filter === undefined && level === 0) return () => true
  const held = record(filter)
  const [first, ...others] = Object.keys(held)
  if (first === undefined) throw new UnknownQuestion("body.filter should be an object.")
  if (first === "and" || first === "or") {
    const all = held[first]
    if (others.length > 0 || !Array.isArray(all) || all.length === 0 || all.length > 100) {
      throw new UnknownQuestion(`body.filter.${first} should be a list of 1 to 100 conditions.`)
    }
    if (level === 2) throw new UnknownQuestion("body.filter is nested more than two levels deep.")
    const tests = all.map((one) => questionOf(one, context, level + 1))
    return (page) =>
      first === "and" ? tests.every((test) => test(page)) : tests.some((test) => test(page))
  }
  const { timestamp } = held
  if (timestamp === undefined) return propertyTest(held, context)
  if (timestamp !== "last_edited_time" && timestamp !== "created_time") {
    throw new UnknownQuestion("body.filter.timestamp is not one of those there are.")
  }
  const [op, expected] = operatorOf(held[timestamp])
  if (!DATE_OPERATORS.has(op)) throw new UnknownQuestion(`body.filter.${op} should be not present.`)
  const test = dateTest(op, expected, context.now)
  return (page) =>
    test(new Date(timestamp === "created_time" ? page.createdAt : page.editedAt).toISOString())
}
