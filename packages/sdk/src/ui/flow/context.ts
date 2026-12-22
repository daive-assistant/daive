import { createContext, useContext } from "react"
import type { ExitRef, FlowEdge } from "./model.ts"

/** What the cards and edges of a canvas may ask of it. */
export interface FlowActions {
  readonly mode: "edit" | "view"
  /** Opens the quick-add menu next to `anchor`, to add a card after `from`; absent: no "+". */
  readonly quickAdd: ((from: ExitRef, anchor: DOMRect) => void) | null
  /** Removes a connection; absent: the lines are the page's, none is removed by hand. */
  readonly disconnect: ((edge: FlowEdge) => void) | null
  /** Puts a card in the middle of `edge`, its "+" at `anchor`; absent: no "+" on the lines. */
  readonly insert: ((edge: FlowEdge, anchor: DOMRect) => void) | null
  /** The edge under the pointer, `null` once it left: its remove button shows meanwhile. */
  readonly hoverEdge: (id: string | null) => void
}

export const FlowContext = createContext<FlowActions>({
  mode: "view",
  quickAdd: null,
  disconnect: null,
  insert: null,
  hoverEdge: () => {},
})

export const useFlow = (): FlowActions => useContext(FlowContext)
