import { type AnyCatalog, type Message, messageOf, renderMessage } from "./Catalog.ts"
import { formatters } from "./Formatters.ts"
import type { Language } from "./Language.ts"
import type { Text, TextParams } from "./Text.ts"

export interface CatalogRegistryOptions {
  /**
   * Told once per key when a Text cannot be rendered: an unknown key, or a message function that
   * threw. `console.warn` by default; every message starts with `[i18n]`, so that a test run can
   * fail on it.
   */
  readonly warn?: (message: string) => void
}

/** Text with its white space collapsed, as an accessible name reads. */
const collapse = (text: string) => text.replace(/\s+/g, " ").trim()

/** How deep Texts may nest inside parameters; deeper ones render empty. */
const MAX_DEPTH = 8

/**
 * The catalogs the app knows, by namespace, to render a `Text` that came over the wire in the
 * reader's language. A key `<namespace>.<message>` is looked up under its longest registered
 * namespace (`core.launch.workspaceUnavailable` under `core.launch`). An unknown key renders as the
 * key itself, and is told once.
 */
export class CatalogRegistry {
  readonly #catalogs = new Map<string, Array<AnyCatalog>>()
  readonly #told = new Set<string>()
  readonly #listeners = new Set<() => void>()
  /** How many holds are on every key (`hold()`), and on the keys of a namespace (`hold(ns)`). */
  #holds = 0
  readonly #scoped = new Map<string, number>()
  readonly #warn: (message: string) => void
  #version = 0

  constructor(options: CatalogRegistryOptions = {}) {
    this.#warn = options.warn ?? ((message) => console.warn(message))
  }

  /**
   * Adds a catalog. A later catalog of the same namespace comes first for the keys it has. Returns
   * what removes it again.
   */
  register(catalog: AnyCatalog): () => void {
    const list = this.#catalogs.get(catalog.namespace) ?? []
    list.unshift(catalog)
    this.#catalogs.set(catalog.namespace, list)
    this.#changed()
    let registered = true
    return () => {
      if (!registered) return
      registered = false
      const current = this.#catalogs.get(catalog.namespace) ?? []
      const index = current.indexOf(catalog)
      if (index >= 0) current.splice(index, 1)
      if (current.length === 0) this.#catalogs.delete(catalog.namespace)
      this.#changed()
    }
  }

  /**
   * Says catalogs are on their way (the plugins', fetched after the page): those of `namespace`
   * and the namespaces under it, or any catalog without one. Until the hold is released, an unknown
   * key it covers renders empty and is not reported: the interface shows it once its sentences are
   * there, and a key still unknown then is reported as usual.
   */
  hold(namespace?: string): () => void {
    if (namespace === undefined) this.#holds++
    else this.#scoped.set(namespace, (this.#scoped.get(namespace) ?? 0) + 1)
    let held = true
    return () => {
      if (!held) return
      held = false
      if (namespace === undefined) this.#holds--
      else {
        const left = (this.#scoped.get(namespace) ?? 1) - 1
        if (left === 0) this.#scoped.delete(namespace)
        else this.#scoped.set(namespace, left)
      }
      this.#changed()
    }
  }

  has(namespace: string): boolean {
    return this.#catalogs.has(namespace)
  }

  namespaces(): ReadonlyArray<string> {
    return [...this.#catalogs.keys()]
  }

  /** The message of a full key in a language, or `undefined` when no catalog has it. */
  lookup(key: string, language: Language): Message | undefined {
    return this.#find(key, language)?.message
  }

  /**
   * Whether the catalogs `text` is read from are registered: a literal, or a key under a
   * registered namespace, and so for the Texts in its parameters. A key that such a catalog lacks
   * counts: it is a bug, told when it renders, not words still on their way.
   */
  hasCatalogsOf(text: Text): boolean {
    return this.#hasCatalogsOf(text, 0)
  }

  /**
   * The keys whose message reads exactly `text` in `language` (white space collapsed), messages
   * without parameters only, in the order the namespaces were registered: how a word of the
   * page becomes a key again (a scenario recorded in the sandbox).
   */
  keysReading(
    text: string,
    language: Language,
  ): ReadonlyArray<{ readonly namespace: string; readonly key: string }> {
    const wanted = collapse(text)
    if (wanted === "") return []
    const found: Array<{ readonly namespace: string; readonly key: string }> = []
    for (const [namespace, list] of this.#catalogs) {
      const keys = new Set(list.flatMap((catalog) => Object.keys(catalog.messages.en)))
      for (const key of keys) {
        const message = list
          .map((catalog) => messageOf(catalog, key, language))
          .find((one) => one !== undefined)
        if (typeof message === "string" && collapse(message) === wanted) {
          found.push({ namespace, key })
        }
      }
    }
    return found
  }

  /** A Text in a language. */
  render(text: Text, language: Language): string {
    return this.#render(text, language, 0)
  }

  /**
   * A message of a catalog, registered or not, with its parameters; nested Texts are rendered
   * through the registry. The typed path of `useT`.
   */
  format(
    catalog: AnyCatalog,
    key: string,
    params: TextParams | undefined,
    language: Language,
  ): string {
    const full = `${catalog.namespace}.${key}`
    const message = messageOf(catalog, key, language)
    if (message === undefined) return this.#unknown(full)
    return this.#format(full, message, params, language, 0)
  }

  /** Changes each time a catalog is added or removed: for `useSyncExternalStore`. */
  readonly version = (): number => this.#version

  /** Calls `listener` after each change of the catalogs. Returns what stops it. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  #render(text: Text, language: Language, depth: number): string {
    if ("literal" in text) return text.literal
    if (depth > MAX_DEPTH) return ""
    const found = this.#find(text.key, language)
    if (found === undefined) return this.#unknown(text.key)
    return this.#format(text.key, found.message, text.params, language, depth)
  }

  #format(
    key: string,
    message: Message,
    params: TextParams | undefined,
    language: Language,
    depth: number,
  ): string {
    try {
      return renderMessage(message, params, formatters(language), (nested) =>
        this.#render(nested, language, depth + 1),
      )
    } catch (error) {
      this.#tell(key, `[i18n] the message ${key} could not be rendered: ${String(error)}`)
      return key
    }
  }

  #hasCatalogsOf(text: Text, depth: number): boolean {
    // Deeper Texts render empty: nothing of theirs is asked for.
    if ("literal" in text || depth > MAX_DEPTH) return true
    if (!this.#hasNamespaceOf(text.key)) return false
    return Object.values(text.params ?? {}).every(
      (param) => typeof param !== "object" || this.#hasCatalogsOf(param, depth + 1),
    )
  }

  #hasNamespaceOf(key: string): boolean {
    for (let dot = key.lastIndexOf("."); dot > 0; dot = key.lastIndexOf(".", dot - 1)) {
      if (this.#catalogs.has(key.slice(0, dot))) return true
    }
    return false
  }

  #find(key: string, language: Language): { readonly message: Message } | undefined {
    for (let dot = key.lastIndexOf("."); dot > 0; dot = key.lastIndexOf(".", dot - 1)) {
      const catalogs = this.#catalogs.get(key.slice(0, dot))
      if (catalogs === undefined) continue
      const rest = key.slice(dot + 1)
      for (const catalog of catalogs) {
        const message = messageOf(catalog, rest, language)
        if (message !== undefined) return { message }
      }
    }
    return undefined
  }

  #unknown(key: string): string {
    if (this.#held(key)) return ""
    this.#tell(key, `[i18n] unknown text key: ${key}`)
    return key
  }

  #held(key: string): boolean {
    if (this.#holds > 0) return true
    for (const namespace of this.#scoped.keys()) {
      if (key.startsWith(`${namespace}.`)) return true
    }
    return false
  }

  #tell(key: string, message: string): void {
    if (this.#told.has(key)) return
    this.#told.add(key)
    this.#warn(message)
  }

  #changed(): void {
    this.#version++
    for (const listener of this.#listeners) listener()
  }
}
