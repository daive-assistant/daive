import { type ComponentType, createContext } from "react"

/** What the control of a relation is given: the item it holds, or its items when it holds several. */
export interface RelationControlProps {
  /** What it points to, as whoever gives the control names it. */
  readonly of: string
  readonly many: boolean
  readonly value: unknown
  readonly onChange: (value: unknown) => void
  readonly id?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly invalid?: boolean | undefined
}

/**
 * The control a relation is picked with, given from above: these components know neither the items
 * nor where they are read. Without one, a relation is typed as a text.
 */
export const RelationControl = createContext<ComponentType<RelationControlProps> | null>(null)
