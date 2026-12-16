import type { LucideIcon, Tint } from "../types.ts"

/**
 * What a flow canvas draws: cards and the connections between them, given as data by the page.
 * The canvas knows nothing of what a card stands for; the page says which exits it has and where
 * they lead, and hears what I do to them.
 */

export interface XY {
  readonly x: number
  readonly y: number
}

/** Where a card is in a run; absent while editing. */
export type FlowStatus =
  | "pending"
  | "running"
  | "waiting"
  | "done"
  | "failed"
  | "stopped"
  | "interrupted"

export interface FlowExit {
  readonly id: string
  /** Shown next to its handle when the card has several exits. */
  readonly label?: string | undefined
  /** Leads to several cards at once (the branches of a parallel block). */
  readonly multiple?: boolean | undefined
}

export interface FlowNode {
  readonly id: string
  readonly icon: LucideIcon
  readonly tint: Tint
  readonly label: string
  /** One line under the label (the script it runs). */
  readonly summary?: string | undefined
  readonly exits: ReadonlyArray<FlowExit>
  /** Whether other cards can lead to it: every card but the start. */
  readonly hasInput: boolean
  /** `start` and `end` round their outer side. */
  readonly shape?: "start" | "end" | undefined
  /** Laid out with the others when absent. */
  readonly position?: XY | undefined
  /** How many problems the page found in it. */
  readonly issues?: number | undefined
  readonly status?: FlowStatus | undefined
  /** Whether Delete removes it; `true` unless said otherwise (never the start). */
  readonly deletable?: boolean | undefined
}

export interface FlowEdge {
  readonly id: string
  readonly source: string
  readonly exit: string
  readonly target: string
  /**
   * `join`: from the last card of a parallel branch to the card after the block. It shows where
   * the branches meet, and is not a connection one can edit.
   */
  readonly kind?: "normal" | "join" | undefined
  /** In a run: the path went this way. */
  readonly taken?: boolean | undefined
}

/** Where a card starts from when it is added after another one. */
export interface ExitRef {
  readonly source: string
  readonly exit: string
}

/** A thing one can add, as the palette and the quick-add menu list it. */
export interface FlowPickItem {
  /** What the page receives when it is picked. */
  readonly type: string
  readonly label: string
  readonly description: string
  /** The group it is listed under, already translated; groups keep the order of their items. */
  readonly group: string
  readonly icon: LucideIcon
  readonly tint: Tint
  /** Words it is also found by. */
  readonly keywords?: string | undefined
}

/** Cards to flash (those Claude just added or changed): each flash has its own `key`. */
export interface FlowFlash {
  readonly ids: ReadonlyArray<string>
  readonly key: number
}

/** The type of the data an item carries while dragged onto a canvas. */
export const FLOW_DRAG_TYPE = "application/x-daive-flow-item"
