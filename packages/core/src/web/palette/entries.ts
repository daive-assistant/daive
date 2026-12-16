import type { IconComponent } from "@daive/sdk/web"
import type { ReactNode } from "react"
import type { SearchText } from "./model/rank.ts"

/**
 * A row the palette may show, before it is searched: what the core's providers (pages, sessions,
 * workspaces, commands) and the plugins' give. `texts[0]` is the label.
 */
export interface Entry {
  readonly id: string
  readonly label: string
  readonly texts: ReadonlyArray<SearchText>
  readonly icon?: IconComponent | undefined
  /** In place of `icon`: a status icon in its tone. */
  readonly leading?: ReactNode
  readonly detail?: ReactNode
  /** On the right; only where its group does not say its kind already. */
  readonly meta?: ReactNode
  /** Its kind in one short word ("Session", "Page"): what "Recent" shows of it. */
  readonly kind?: string | undefined
  readonly shortcut?: string | undefined
  /** Where it leads, when it is a place: "Recent" keeps it to open it again. */
  readonly href?: string | undefined
  readonly run: () => void
}

/** An entry searched by its label, and by `others` with a lesser weight. */
export const entry = (
  fields: Omit<Entry, "texts">,
  others: ReadonlyArray<string | null | undefined> = [],
): Entry => ({
  ...fields,
  texts: [
    { text: fields.label, weight: 1 },
    ...others
      .filter((text): text is string => typeof text === "string" && text !== "")
      .map((text) => ({ text, weight: 0.5 })),
  ],
})
