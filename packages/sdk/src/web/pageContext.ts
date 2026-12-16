import {
  PAGE_CONTEXT_LIST_MAX,
  PAGE_CONTEXT_TEXT_MAX,
  PAGE_CONTEXT_VERSION,
  type PageContext,
  type PageContextField,
  type PageContextPart,
  type PageContextValue,
} from "../contracts/index.ts"

/**
 * The registry of the page context, without React: each mounted describer holds an entry read on
 * demand, the router holds the route; `read` merges what they say at that moment. It keeps nothing
 * once read: whoever asks for a page context stores it if it must. `usePageContext` and
 * `readPageContext` are its React side.
 */

/** The route the router shows: its pattern and its title as the page shows it. */
export interface PageRoute {
  /** `/sessions/:id`, `/p/<plugin>/<path>`; `null` for Not found. */
  readonly pattern: string | null
  readonly title: string
}

const cutText = (text: string) =>
  text.length > PAGE_CONTEXT_TEXT_MAX ? `${text.slice(0, PAGE_CONTEXT_TEXT_MAX - 1)}…` : text

const cutValue = (value: PageContextValue): PageContextValue => {
  if (typeof value === "string") return cutText(value)
  if (Array.isArray(value)) return value.slice(0, PAGE_CONTEXT_LIST_MAX).map(cutText)
  return value
}

/** A part's fields as they may be kept: never a `secret`, every value within the bounds. */
const keptFields = (
  fields: PageContextPart["fields"],
): Readonly<Record<string, PageContextField>> => {
  const kept: Record<string, PageContextField> = {}
  for (const [name, field] of Object.entries(fields)) {
    if (field.sensitivity === "secret") continue
    kept[name] = { value: cutValue(field.value), sensitivity: field.sensitivity }
  }
  return kept
}

/**
 * The page context of `path` from what the route and the describers say now. Pure.
 * - A `secret` field never enters; texts and lists are cut (`PAGE_CONTEXT_TEXT_MAX`,
 *   `PAGE_CONTEXT_LIST_MAX`: a list's count says how many there are).
 * - The `page` parts of one owner merge into one (a page's own components add to its part; the
 *   later wins a field both give); every other part stays apart (two dialogs are two).
 * - The `page` parts come first, then the others in the order they mounted.
 */
export const mergePageContext = (input: {
  readonly path: string
  readonly route: PageRoute | null
  readonly parts: ReadonlyArray<PageContextPart | null>
}): PageContext => {
  const pages = new Map<string, Record<string, PageContextField>>()
  const others: Array<PageContextPart> = []
  for (const part of input.parts) {
    if (part === null) continue
    const fields = keptFields(part.fields)
    if (part.kind === "page") {
      pages.set(part.owner, { ...pages.get(part.owner), ...fields })
    } else {
      others.push({ owner: part.owner, kind: part.kind, fields })
    }
  }
  return {
    version: PAGE_CONTEXT_VERSION,
    path: cutText(input.path),
    route: input.route?.pattern ?? null,
    title: cutText(input.route?.title ?? ""),
    parts: [...[...pages].map(([owner, fields]) => ({ owner, kind: "page", fields })), ...others],
  }
}

export interface PageContextRegistry {
  /** Adds a describer, read through `read` when the context is read (`null`: nothing now). */
  readonly add: (read: () => PageContextPart | null) => {
    readonly changed: () => void
    readonly remove: () => void
  }
  /** The route shown; the last one set wins until it is removed. */
  readonly setRoute: (route: PageRoute) => { readonly remove: () => void }
  /** The page context of `path` now. */
  readonly read: (path: string) => PageContext
  /** Called when a describer comes, changes or goes; returns how to stop. */
  readonly subscribe: (listener: () => void) => () => void
}

/** A registry of its own: the app holds one (`pageContextRegistry`), a test makes another. */
export const createPageContextRegistry = (): PageContextRegistry => {
  let next = 0
  const entries = new Map<number, () => PageContextPart | null>()
  const routes = new Map<number, PageRoute>()
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  // A describer that throws describes nothing: reading the context never breaks a page.
  const safely = (read: () => PageContextPart | null): PageContextPart | null => {
    try {
      return read()
    } catch {
      return null
    }
  }
  return {
    add: (read) => {
      const id = next++
      entries.set(id, read)
      notify()
      return {
        changed: notify,
        remove: () => {
          if (entries.delete(id)) notify()
        },
      }
    },
    setRoute: (route) => {
      const id = next++
      routes.set(id, route)
      notify()
      return {
        remove: () => {
          if (routes.delete(id)) notify()
        },
      }
    },
    read: (path) =>
      mergePageContext({
        path,
        route: [...routes.values()].at(-1) ?? null,
        parts: [...entries.values()].map(safely),
      }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
