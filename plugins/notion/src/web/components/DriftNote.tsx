import type { ReactNode } from "react"
import type { Drift, NotionPage } from "../../shared/index.ts"

/**
 * What changed in Notion while Claude works on a page. A place for now: the list and the page
 * beside it call it already.
 */

/**
 * `Tell the session` (`t`): puts the sentence in the composer of the session that read the page,
 * without sending it, then takes the change away. From a page's id alone, since a row does not
 * hold what changed.
 */
export const useTellSession = (): ((page: string) => void) => () => undefined

/** The banner of a page: what changed and when, `Tell the session`, `Dismiss`. */
export const DriftNote = (_props: {
  readonly page: NotionPage
  readonly drift: Drift
}): ReactNode => null
