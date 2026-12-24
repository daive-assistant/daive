import type { QueryCodec } from "@daive/sdk/web"
import { PLUGIN_ID } from "../../shared/index.ts"

/** The addresses of the plugin's pages. Pure. */

const BASE = `/p/${PLUGIN_ID}`

export const HOME_ROUTE = BASE
export const THINGS_ROUTE = `${BASE}/things`
export const ONTOLOGY_ROUTE = `${BASE}/ontology`
/** The ontology with Claude beside it. */
export const ONTOLOGY_WITH_CLAUDE = `${ONTOLOGY_ROUTE}?claude=1`
export const SETTINGS_ROUTE = `/settings/plugins/${PLUGIN_ID}`

/** A thing's page. The id of a thing of my tools holds what its tool says: a `/`, a `!`. */
export const thingRoute = (id: string): string => `${BASE}/t/${encodeURIComponent(id)}`

export const newThingRoute = (type: string | null): string =>
  type === null ? `${BASE}/new` : `${BASE}/new?type=${encodeURIComponent(type)}`

/** What the list shows: what I look for, of which type, and only what waits for me. */
export interface ThingsQuery {
  readonly words: string
  readonly type: string | null
  readonly only: "contradictions" | "misfits" | null
}
export const NO_QUERY: ThingsQuery = { words: "", type: null, only: null }

const searchOf = ({ words, type, only }: ThingsQuery): string => {
  const params = new URLSearchParams()
  if (words !== "") params.set("q", words)
  if (type !== null) params.set("type", type)
  if (only !== null) params.set("only", only)
  const text = params.toString()
  return text === "" ? "" : `?${text}`
}

export const THINGS_CODEC: QueryCodec<ThingsQuery> = {
  decode: (params) => {
    const only = params.get("only")
    return {
      words: params.get("q") ?? "",
      type: params.get("type") || null,
      only: only === "contradictions" || only === "misfits" ? only : null,
    }
  },
  encode: searchOf,
}

export const thingsRoute = (query: Partial<ThingsQuery>): string =>
  `${THINGS_ROUTE}${searchOf({ ...NO_QUERY, ...query })}`

/** Neo4j Browser, served by the base itself; `null` when its address is not one of the web. */
export const browserOf = (origin: string): string | null => {
  const url = URL.canParse(origin) ? new URL(origin) : null
  return url !== null && (url.protocol === "http:" || url.protocol === "https:")
    ? `${url.origin}/browser/`
    : null
}
