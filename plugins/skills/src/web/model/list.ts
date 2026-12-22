import { foldText } from "@daive/sdk/ui"
import type { QueryCodec } from "@daive/sdk/web"
import {
  type Invocation,
  placeKey,
  type SkillPlace,
  type SkillSummary,
  skillPath,
} from "../../shared/skill.ts"

/** The list page's filters, kept in the route (`?q=&invocation=&place=&sort=`). Pure. */

export type InvocationFilter = "all" | Invocation | "issues"
export type SortKey = "name" | "updated"

export interface ListFilter {
  readonly query: string
  readonly invocation: InvocationFilter
  /** `all`, `mine`, `plugins`, or `w:<workspace id>`. */
  readonly place: string
  readonly sort: SortKey
}

export const NO_FILTER: ListFilter = { query: "", invocation: "all", place: "all", sort: "name" }

export const INVOCATION_FILTERS: ReadonlyArray<InvocationFilter> = [
  "all",
  "auto",
  "manual",
  "claudeOnly",
  "inactive",
  "issues",
]

export const filterOfQuery = (query: URLSearchParams): ListFilter => {
  const invocation = query.get("invocation") ?? "all"
  const sort = query.get("sort")
  return {
    query: query.get("q") ?? "",
    invocation: (INVOCATION_FILTERS as ReadonlyArray<string>).includes(invocation)
      ? (invocation as InvocationFilter)
      : "all",
    place: query.get("place") ?? "all",
    sort: sort === "updated" ? "updated" : "name",
  }
}

export const queryOfFilter = (filter: ListFilter): string => {
  const query = new URLSearchParams()
  if (filter.query !== "") query.set("q", filter.query)
  if (filter.invocation !== "all") query.set("invocation", filter.invocation)
  if (filter.place !== "all") query.set("place", filter.place)
  if (filter.sort !== "name") query.set("sort", filter.sort)
  return query.toString()
}

/** The list's filter in its route. */
export const FILTER_CODEC: QueryCodec<ListFilter> = {
  decode: filterOfQuery,
  encode: (filter) => {
    const text = queryOfFilter(filter)
    return text === "" ? "" : `?${text}`
  },
}

/** The key of a place's filter: `mine`, `plugins` for any plugin, `w:<id>`. */
export const placeFilterOf = (place: SkillPlace): string =>
  place._tag === "Plugin" ? "plugins" : placeKey(place)

/** Whether `skill` matches the search `query`: its command, description or allowed tools. */
export const matchesQuery = (skill: SkillSummary, query: string): boolean => {
  const needle = foldText(query.trim())
  if (needle === "") return true
  return [skill.command, skill.description ?? "", ...skill.allowedTools].some((text) =>
    foldText(text).includes(needle),
  )
}

export const matchesInvocation = (skill: SkillSummary, filter: InvocationFilter): boolean =>
  filter === "all"
    ? true
    : filter === "issues"
      ? skill.issues.length > 0
      : skill.invocation === filter

export const matchesPlace = (skill: SkillSummary, place: string): boolean =>
  place === "all" || placeFilterOf(skill.place) === place

const byName = (a: SkillSummary, b: SkillSummary) =>
  a.command.localeCompare(b.command, "en", { sensitivity: "base", numeric: true })

/** The skills `filter` shows, in its order. */
export const filterSkills = (
  skills: ReadonlyArray<SkillSummary>,
  filter: ListFilter,
): ReadonlyArray<SkillSummary> =>
  skills
    .filter(
      (skill) =>
        matchesQuery(skill, filter.query) &&
        matchesInvocation(skill, filter.invocation) &&
        matchesPlace(skill, filter.place),
    )
    .toSorted((a, b) =>
      filter.sort === "updated"
        ? (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || byName(a, b)
        : byName(a, b),
    )

/** The key of a skill in the page: its place and folder. */
export const skillKey = (skill: Pick<SkillSummary, "place" | "folder">): string =>
  `${placeKey(skill.place)}/${skill.folder}`

/** The page of a skill, under the plugin's route. */
export const editorPath = (skill: Pick<SkillSummary, "place" | "folder">): string =>
  skillPath(skill.place, skill.folder)
