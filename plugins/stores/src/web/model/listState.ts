import type { QueryCodec } from "@daive/sdk/web"
import { type Filter, type ItemsQuery, PAGE_SIZE } from "../../shared/query.ts"
import type { Sort } from "../../shared/store.ts"

/** What the list of a store shows, as its address says it. */
export interface ListState {
  readonly search: string
  readonly filters: ReadonlyArray<Filter>
  readonly unfit: boolean
  /** `null`: the store's own order. */
  readonly sort: Sort | null
  /** From 1. */
  readonly page: number
}

export const NOTHING_ASKED: ListState = {
  search: "",
  filters: [],
  unfit: false,
  sort: null,
  page: 1,
}

const IN = "in."
const FROM = "from."
const TO = "to."

/** `?q=ada&in.status=active&in.status=lead&from.age=3&sort=-name&page=2`. */
export const listCodec: QueryCodec<ListState> = {
  decode: (params) => {
    const fields = [
      ...new Set(
        [...params.keys()].flatMap((key) => {
          const prefix = [IN, FROM, TO].find((one) => key.startsWith(one))
          return prefix === undefined ? [] : [key.slice(prefix.length)]
        }),
      ),
    ]
    const sort = params.get("sort") ?? ""
    const page = Number(params.get("page"))
    return {
      search: params.get("q") ?? "",
      filters: fields.map((field): Filter => {
        const values = params.getAll(`${IN}${field}`)
        const [from, to] = [params.get(`${FROM}${field}`), params.get(`${TO}${field}`)]
        return {
          field,
          ...(values.length === 0 ? {} : { in: values }),
          ...(from === null ? {} : { from }),
          ...(to === null ? {} : { to }),
        }
      }),
      unfit: params.get("unfit") === "1",
      sort:
        sort === ""
          ? null
          : sort.startsWith("-")
            ? { field: sort.slice(1), descending: true }
            : { field: sort },
      page: Number.isInteger(page) && page > 1 ? page : 1,
    }
  },
  encode: ({ search, filters, unfit, sort, page }) => {
    const params = new URLSearchParams()
    if (search.trim() !== "") params.set("q", search)
    for (const filter of filters) {
      for (const value of filter.in ?? []) params.append(`${IN}${filter.field}`, value)
      if (filter.from !== undefined) params.set(`${FROM}${filter.field}`, filter.from)
      if (filter.to !== undefined) params.set(`${TO}${filter.field}`, filter.to)
    }
    if (unfit) params.set("unfit", "1")
    if (sort !== null) params.set("sort", `${sort.descending === true ? "-" : ""}${sort.field}`)
    if (page > 1) params.set("page", String(page))
    const text = params.toString()
    return text === "" ? "" : `?${text}`
  },
}

/** Whether something narrows the list. */
export const isNarrowed = ({ search, filters, unfit }: ListState): boolean =>
  search.trim() !== "" || filters.length > 0 || unfit

/** `state` with the filter of a field, or without it when it says nothing; back to page 1. */
export const withFilter = (state: ListState, filter: Filter): ListState => {
  const says = (filter.in?.length ?? 0) > 0 || filter.from !== undefined || filter.to !== undefined
  const at = state.filters.findIndex((one) => one.field === filter.field)
  const others = state.filters.filter((one) => one.field !== filter.field)
  return {
    ...state,
    page: 1,
    filters: !says
      ? others
      : at < 0
        ? [...others, filter]
        : state.filters.map((one) => (one.field === filter.field ? filter : one)),
  }
}

/** The order a click on the header of `field` gives: up, then down, then the store's own. */
export const nextSort = (sort: Sort | null, field: string): Sort | null =>
  sort?.field !== field ? { field } : sort.descending === true ? null : { field, descending: true }

/** What the state asks the server; an index the store no longer has is left out. */
export const queryOf = (state: ListState, indexes: ReadonlyArray<string>): ItemsQuery => ({
  search: state.search,
  filters: state.filters.filter((one) => indexes.includes(one.field)),
  unfit: state.unfit,
  sort: state.sort,
  offset: (state.page - 1) * PAGE_SIZE,
  limit: PAGE_SIZE,
})
