import { type ReactNode, useLayoutEffect } from "react"
import type { PageContext, PageContextPart, Sensitivity } from "../contracts/index.ts"
import {
  type DescribedPart,
  type DescribedSensitivity,
  PageContextPort,
  useDescribedPart,
} from "../ui/index.ts"
import { createPageContextRegistry, type PageRoute } from "./pageContext.ts"
import { currentQuery, currentRoute } from "./router.tsx"

/**
 * The page context of the app: each page, the core's and a plugin's, says what it is and what it
 * shows with `usePageContext`; the UI library's components and the SDK's frames describe
 * themselves (`PageContextProvider` gives them the registry). `readPageContext` reads it all at
 * once, without an RPC, when something asks (the Devtools, a test).
 */

// The UI library mirrors the classes: both must stay the same set.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const sameClasses: Same<DescribedSensitivity, Sensitivity> = true
const sameParts: Same<DescribedPart, PageContextPart> = true
void sameClasses
void sameParts

/** The app's registry: one per window. */
export const pageContextRegistry = createPageContextRegistry()

/**
 * Describes `part` while the calling component is mounted (`null`: nothing for now). A page gives
 * at least its kind and its main subject, its own id as owner (`core` for the core's):
 *
 * ```ts
 * usePageContext({
 *   owner: "todo",
 *   kind: "page",
 *   fields: { page: pageField.technical("list"), list: pageField.reference("groceries") },
 * })
 * ```
 *
 * Each field carries its class (`pageField.*`): ids, counts and states are `technical`,
 * references to a thing `reference`, titles and messages `written`, names `personal`; a `secret`
 * never enters. The `page` parts of one owner merge into one.
 */
export const usePageContext = (part: PageContextPart | null) =>
  useDescribedPart(pageContextRegistry, part)

/** `usePageContext` as a component, for a place where a hook cannot go (a render callback). */
export const PagePart = ({ part }: { readonly part: PageContextPart | null }) => {
  usePageContext(part)
  return null
}

/** The route the router shows, while it shows it: the router's, not a page's. */
export const usePageRoute = (route: PageRoute) => {
  const { pattern, title } = route
  useLayoutEffect(() => pageContextRegistry.setRoute({ pattern, title }).remove, [pattern, title])
}

/** The address shown, with its query. */
const currentPath = () => {
  const query = currentQuery().toString()
  return query === "" ? currentRoute() : `${currentRoute()}?${query}`
}

/** The page context now, read on demand; nothing is kept. */
export const readPageContext = (): PageContext => pageContextRegistry.read(currentPath())

/** Calls `listener` when a part of the page context comes, changes or goes. */
export const onPageContextChange = (listener: () => void): (() => void) =>
  pageContextRegistry.subscribe(listener)

/** Gives the UI library's components the app's registry: they describe themselves in it. */
export const PageContextProvider = ({ children }: { readonly children: ReactNode }) => (
  <PageContextPort value={pageContextRegistry}>{children}</PageContextPort>
)
