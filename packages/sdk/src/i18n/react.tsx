import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react"
import type { ArgsOf, Catalog, Messages } from "./Catalog.ts"
import type { CatalogRegistry } from "./CatalogRegistry.ts"
import { type Formatters, formatters } from "./Formatters.ts"
import type { Language } from "./Language.ts"
import type { Text, TextParams } from "./Text.ts"

interface I18n {
  readonly language: Language
  readonly registry: CatalogRegistry
  readonly formatters: Formatters
  /** The registry's version: a new value when a catalog comes or goes, so that texts render again. */
  readonly version: number
}

const I18nContext = createContext<I18n | null>(null)

const useI18n = (): I18n => {
  const i18n = useContext(I18nContext)
  if (i18n === null) throw new Error("@daive/sdk/i18n/react: no I18nProvider above")
  return i18n
}

/**
 * Gives the reader's language and the catalogs to everything below. Texts render again when the
 * language changes or a catalog is registered.
 */
export const I18nProvider = (props: {
  readonly language: Language
  readonly registry: CatalogRegistry
  readonly children?: ReactNode
}): ReactNode => {
  const { language, registry } = props
  const version = useSyncExternalStore(registry.subscribe, registry.version, registry.version)
  const value = useMemo(
    () => ({ language, registry, formatters: formatters(language), version }),
    [language, registry, version],
  )
  return <I18nContext value={value}>{props.children}</I18nContext>
}

export const useLanguage = (): Language => useI18n().language

export const useFormatters = (): Formatters => useI18n().formatters

/**
 * The messages of a catalog in the reader's language, with the parameters of each checked against
 * the English message: `const t = useT(SessionsMessages); t("title")`. The catalog need not be
 * registered.
 */
export const useT = <NS extends string, M extends Messages>(
  catalog: Catalog<NS, M>,
): (<K extends keyof M & string>(key: K, ...params: ArgsOf<M[K]>) => string) => {
  const i18n = useI18n()
  return useCallback(
    <K extends keyof M & string>(key: K, ...params: ArgsOf<M[K]>): string =>
      i18n.registry.format(catalog, key, params[0] as TextParams | undefined, i18n.language),
    [i18n, catalog],
  )
}

/**
 * Whether a `Text` can be rendered now: a literal, or a key a registered catalog has. It changes
 * as catalogs come, so that a page holding Texts of a plugin just enabled can wait for its words
 * instead of showing their keys.
 */
export const useHasText = (): ((text: Text) => boolean) => {
  const i18n = useI18n()
  return useCallback(
    (text: Text) => !("key" in text) || i18n.registry.lookup(text.key, i18n.language) !== undefined,
    [i18n],
  )
}

/**
 * Whether the catalogs a `Text` is read from are registered now (`CatalogRegistry.hasCatalogsOf`).
 * It changes as catalogs come and go, so that what holds Texts of a plugin can wait for its words
 * while they are on their way; unlike `useHasText`, a key its catalog lacks still renders, and is
 * told.
 */
export const useHasCatalogs = (): ((text: Text) => boolean) => {
  const i18n = useI18n()
  return useCallback((text: Text) => i18n.registry.hasCatalogsOf(text), [i18n])
}

/** Renders any `Text` in the reader's language, such as one that came from the server. */
export const useText = (): ((text: Text) => string) => {
  const i18n = useI18n()
  return useCallback((text: Text) => i18n.registry.render(text, i18n.language), [i18n])
}

/** A `Text` in the reader's language. */
export const TextView = (props: { readonly text: Text }): ReactNode => useText()(props.text)
