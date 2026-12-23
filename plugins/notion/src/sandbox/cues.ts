import {
  type FakeDatabase,
  type FakeNotion,
  type FakePage,
  type FakeProperty,
  pageNamed,
  sourceOf,
  type Unanswered,
} from "./state.ts"
import { ANA, EVERY_COLUMN, TASKS, taskId, taskPage, VISIBLE_COLUMNS } from "./world.ts"

/** What can happen in the fake Notion, as pure changes of its world: a colleague edits, it stops answering. */

/** The page the cues are about when they name none. */
export const CUE_PAGE = "TASK-31"
/** The one `row-trashed` throws away. */
export const TRASHED_PAGE = "TASK-40"
/** The one a session of the seed `ready` has read, which the cue `change` edits. */
export const READ_PAGE = "TASK-33"

/** How many rows « Sprint board » has after `many` without a count: more than Daive keeps. */
export const MANY = 2_100
/** The most `many` makes. */
export const MANY_AT_MOST = 5_000

const MINUTE = 60_000

/** Ana edits the page `id`. */
const edit = (
  world: FakeNotion,
  id: string,
  now: number,
  f: (page: FakePage) => Partial<FakePage>,
): FakeNotion => ({
  ...world,
  pages: world.pages.map((one) =>
    one.id === id ? { ...one, ...f(one), editedAt: now, editedBy: ANA.id } : one,
  ),
})

/**
 * Ana rewrites a sentence of the page, `TASK-31`'s « Users export every column. » first; then, each
 * time, she adds a line, so that each play is a change of its own. `text`: the line she adds.
 */
export const pageEdited = (
  world: FakeNotion,
  now: number,
  args: { readonly page?: string | undefined; readonly text?: string | undefined } = {},
): FakeNotion =>
  edit(world, pageNamed(world, args.page ?? CUE_PAGE).id, now, ({ markdown }) => {
    if (args.text === undefined && markdown.includes(EVERY_COLUMN)) {
      return { markdown: markdown.replace(EVERY_COLUMN, VISIBLE_COLUMNS) }
    }
    const nth = markdown.split("Edited by Ana").length
    return { markdown: `${markdown}\n\n${args.text ?? `Edited by Ana, ${nth}.`}` }
  })

/** Ana moves the page to the status named, else to the next one. */
export const statusMoved = (
  world: FakeNotion,
  now: number,
  args: { readonly page?: string | undefined; readonly status?: string | undefined } = {},
): FakeNotion => {
  const page = pageNamed(world, args.page ?? CUE_PAGE)
  const status = sourceOf(world, page.source)?.properties.find((one) => one.type === "status")
  const names = (status?.options ?? []).map((one) => one.name)
  const at = names.indexOf(String(status === undefined ? "" : page.properties[status.id]))
  const next = args.status ?? names[(at + 1) % names.length]
  if (status === undefined || next === undefined || !names.includes(next)) {
    throw new Error(`The page has no status ${args.status ?? ""}. It has: ${names.join(", ")}.`)
  }
  return edit(world, page.id, now, ({ properties }) => ({
    properties: { ...properties, [status.id]: next },
  }))
}

/** Ana throws a row away: it leaves the questions, and says it is in the trash. */
export const rowTrashed = (
  world: FakeNotion,
  now: number,
  args: { readonly page?: string | undefined } = {},
): FakeNotion =>
  edit(world, pageNamed(world, args.page ?? TRASHED_PAGE).id, now, () => ({ trashed: true }))

/** Changes the properties of « Tasks ». */
const reshaped = (
  world: FakeNotion,
  f: (properties: ReadonlyArray<FakeProperty>) => ReadonlyArray<FakeProperty>,
): FakeNotion => ({
  ...world,
  databases: world.databases.map((database) => ({
    ...database,
    sources: database.sources.map((source) =>
      source.id === TASKS.source ? { ...source, properties: f(source.properties) } : source,
    ),
  })),
})

/** Ana removes the property Status of « Tasks », with what its rows had in it. */
export const propertyRemoved = (world: FakeNotion): FakeNotion => {
  const after = reshaped(world, (all) => all.filter((one) => one.id !== TASKS.status))
  return {
    ...after,
    pages: after.pages.map((page) => {
      if (page.source !== TASKS.source) return page
      const { [TASKS.status]: _gone, ...properties } = page.properties
      return { ...page, properties }
    }),
  }
}

/** Ana renames the property Status of « Tasks »: its id stays. */
export const propertyRenamed = (world: FakeNotion): FakeNotion =>
  reshaped(world, (all) =>
    all.map((one) => (one.id === TASKS.status ? { ...one, name: "Progress" } : one)),
  )

/** I can no longer see the page named; without one, the database « Tasks » and all its rows. */
export const unshared = (
  world: FakeNotion,
  args: { readonly page?: string | undefined } = {},
): FakeNotion => {
  if (args.page !== undefined) {
    const { id } = pageNamed(world, args.page)
    return {
      ...world,
      pages: world.pages.map((one) => (one.id === id ? { ...one, hidden: true } : one)),
    }
  }
  const hide = (one: FakeDatabase) => (one.id === TASKS.database ? { ...one, hidden: true } : one)
  return { ...world, databases: world.databases.map(hide) }
}

/** Notion asks to wait: rate limited, or overloaded. */
export const limited = (
  world: FakeNotion,
  now: number,
  args: { readonly status?: 429 | 529 | undefined; readonly seconds?: number | undefined } = {},
): FakeNotion => ({
  ...world,
  limited: { status: args.status ?? 429, until: now + (args.seconds ?? 60) * 1000 },
})

/** The next write alone is answered by a 503: saved and told, saved and untold, or lost. */
export const unansweredNext = (world: FakeNotion, as: Unanswered = "saved"): FakeNotion => ({
  ...world,
  unanswered: as,
})

export const down = (world: FakeNotion): FakeNotion => ({ ...world, down: true })

/** Notion answers again, whatever kept it from it. */
export const up = (world: FakeNotion): FakeNotion => ({
  ...world,
  down: false,
  limited: null,
  unanswered: "none",
})

const isOnBoard = (page: FakePage): boolean => {
  const teams = page.properties[TASKS.team]
  return (
    page.source === TASKS.source && !page.trashed && Array.isArray(teams) && teams.includes("Web")
  )
}

/** « Sprint board » has no row any more. */
export const emptied = (world: FakeNotion, now: number): FakeNotion => ({
  ...world,
  pages: world.pages.map((one) =>
    isOnBoard(one) ? { ...one, trashed: true, editedAt: now, editedBy: ANA.id } : one,
  ),
})

/** « Sprint board » has `count` rows: those it has, the latest edits first, and made-up ones. */
export const many = (
  world: FakeNotion,
  now: number,
  args: { readonly count?: number | undefined } = {},
): FakeNotion => {
  const count = args.count ?? MANY
  if (!Number.isInteger(count) || count < 0 || count > MANY_AT_MOST) {
    throw new Error(`A count of rows is a whole number from 0 to ${MANY_AT_MOST}.`)
  }
  const held = world.pages.filter(isOnBoard).toSorted((a, b) => b.editedAt - a.editedAt)
  const kept = new Set(held.slice(0, count).map((one) => one.id))
  const highest = Math.max(0, ...world.pages.map((one) => Number(one.properties[TASKS.key] ?? 0)))
  const added = Array.from({ length: count - kept.size }, (_, index) => {
    const number = highest + index + 1
    return {
      ...taskPage(
        {
          number,
          title: `Check the report ${index + 1}`,
          status: "Not started",
          person: null,
          due: null,
          priority: "Low",
          edited: 0,
          text: "",
        },
        now - index * MINUTE,
      ),
      // Past the ids of every other page.
      id: taskId(500_000 + number),
    }
  })
  return {
    ...world,
    pages: [...world.pages.filter((one) => !isOnBoard(one) || kept.has(one.id)), ...added],
  }
}

/** Ana writes `text` in the page a session of the seed has read, and in its title. */
export const changed = (
  world: FakeNotion,
  now: number,
  args: { readonly text: string },
): FakeNotion =>
  edit(world, pageNamed(world, READ_PAGE).id, now, ({ markdown }) => ({
    title: args.text,
    markdown: `${markdown}\n\n${args.text}`,
  }))

/** The names of the cues `remoteConformance` plays. */
export const CONFORMANCE_CUES = {
  empty: { name: "empty" },
  many: { name: "many" },
  change: { name: "change" },
} as const
