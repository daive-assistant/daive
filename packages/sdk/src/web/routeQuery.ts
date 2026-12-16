import { useCallback, useEffect, useMemo } from "react"
import { currentQuery, currentRoute, navigate, useQuery } from "./router.tsx"

/**
 * A page's state kept in its route's query (`?stage=ready&labels=a,b`), so that a link reopens the
 * same page: how the query is read from the parameters, and written back.
 */
export interface QueryCodec<Q> {
  /** The state the parameters say; what they do not say is the default. */
  readonly decode: (params: URLSearchParams) => Q
  /** The query that says `query`, the defaults left out: `""` or `"?a=b"`. */
  readonly encode: (query: Q) => string
}

/**
 * Part of a page's query remembered in this browser, per key (per view, say): a visit without a
 * query takes it back, and the address then says it.
 */
export interface QueryMemory<Q> {
  /** The key `query` is remembered under, in `localStorage`. */
  readonly keyOf: (query: Q) => string
  /** What of `query` is remembered there, as parameters without `?` (its filters, say). */
  readonly kept: (query: Q) => string
}

/**
 * A change of the page's query, made on the query of the address when it is called: two changes
 * in a row (a stage, then a letter typed) each keep the other, before the first is even rendered.
 * `replace` (the default) leaves no entry in the history.
 */
export type QueryUpdate<Q> = (
  change: (now: Q) => Q,
  options?: { readonly replace?: boolean },
) => void

/** The values of the parameter `name`, as a list: `a,b` (or `name=a&name=b`), trimmed, once each. */
export const listParam = (params: URLSearchParams, name: string): ReadonlyArray<string> => [
  ...new Set(
    params
      .getAll(name)
      .flatMap((value) => value.split(","))
      .map((value) => value.trim())
      .filter((value) => value !== ""),
  ),
]

/** The value of the parameter `name` when it is one of `values`, else `null`. */
export const oneOfParam = <A extends string>(
  params: URLSearchParams,
  name: string,
  values: ReadonlyArray<A>,
): A | null => {
  const value = params.get(name)
  return values.find((one) => one === value) ?? null
}

/** `params` as the query of a route: `""` when empty, else `?a=b`, its commas left readable. */
export const searchOf = (params: URLSearchParams): string => {
  const text = params.toString().replace(/%2C/g, ",")
  return text === "" ? "" : `?${text}`
}

/**
 * Parameters from a record, in its order: a `null`, `undefined`, `""` or empty list is left out
 * (a default), a list is joined with commas. `searchOf(paramsOf({ stage, labels }))`.
 */
export const paramsOf = (
  values: Readonly<Record<string, string | ReadonlyArray<string> | null | undefined>>,
): URLSearchParams => {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue
    const text = typeof value === "string" ? value : value.join(",")
    if (text !== "") params.set(name, text)
  }
  return params
}

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // A browser that keeps nothing: the query lives in the address only.
  }
}

/**
 * The query of `params`; without any parameter, and with a `memory`, what is remembered under the
 * key of the bare query (`stored` reads it), else the defaults. Pure.
 */
export const restoredQuery = <Q>(
  codec: QueryCodec<Q>,
  params: URLSearchParams,
  memory: QueryMemory<Q> | undefined,
  stored: (key: string) => string | null,
): Q => {
  const query = codec.decode(params)
  if (memory === undefined || [...params.keys()].length > 0) return query
  return codec.decode(new URLSearchParams(stored(memory.keyOf(query)) ?? ""))
}

/**
 * The page's state kept in its route's query, read as `codec` says, and the way to change it:
 * `const [query, update] = useRouteQuery(codec); update((now) => ({ ...now, stage }))`. Each change
 * builds on the address at that moment, not on the last render, and shows on the same route.
 *
 * With `memory`, each change is also remembered under its key, a visit without a query takes back
 * what is remembered (the address then says it), and the third value reads what is remembered
 * under a key: `{ ...recalled(keyOf(view)), view }` to show another view with its own filters.
 */
export const useRouteQuery = <Q>(
  codec: QueryCodec<Q>,
  options?: { readonly memory?: QueryMemory<Q> },
): readonly [Q, QueryUpdate<Q>, (key: string) => Q] => {
  const memory = options?.memory
  const params = useQuery()
  const query = useMemo(() => restoredQuery(codec, params, memory, read), [codec, params, memory])
  const update = useCallback<QueryUpdate<Q>>(
    (change, updateOptions) => {
      // The address now, not this render's: a change a moment ago may not be rendered yet.
      const next = change(restoredQuery(codec, currentQuery(), memory, read))
      if (memory !== undefined) write(memory.keyOf(next), memory.kept(next))
      navigate(`${currentRoute()}${codec.encode(next)}`, {
        replace: updateOptions?.replace ?? true,
      })
    },
    [codec, memory],
  )
  const recalled = useCallback(
    (key: string) => codec.decode(new URLSearchParams(read(key) ?? "")),
    [codec],
  )
  // A visit without a query takes back what is remembered: the address says it.
  const address = codec.encode(query)
  const bare = [...params.keys()].length === 0
  useEffect(() => {
    if (memory === undefined || !bare || address === "") return
    navigate(`${currentRoute()}${address}`, { replace: true })
  }, [memory, bare, address])
  return [query, update, recalled]
}
