import type { LucideIcon, Tint } from "@daive/sdk/ui"
import {
  Bot,
  Braces,
  CircleDashed,
  GitBranch,
  Hourglass,
  ListChecks,
  MessageCircleQuestionMark,
  Play,
  Repeat,
  Split,
} from "lucide-react"
import type { GraphFrame, GraphNode } from "../model/graph.ts"

/** How a card of each kind looks on the canvas. */
export const CARD_LOOKS: Readonly<
  Record<GraphNode["kind"], { readonly icon: LucideIcon; readonly tint: Tint }>
> = {
  start: { icon: Play, tint: "zinc" },
  empty: { icon: CircleDashed, tint: "stone" },
  action: { icon: Bot, tint: "violet" },
  function: { icon: Braces, tint: "emerald" },
  ask: { icon: MessageCircleQuestionMark, tint: "amber" },
  wait: { icon: Hourglass, tint: "sky" },
  if: { icon: GitBranch, tint: "indigo" },
  parallel: { icon: Split, tint: "indigo" },
  each: { icon: ListChecks, tint: "indigo" },
  repeat: { icon: Repeat, tint: "indigo" },
}

/** How a frame of each kind of block looks. */
export const FRAME_LOOKS: Readonly<
  Record<GraphFrame["kind"], { readonly icon: LucideIcon; readonly tint: Tint }>
> = {
  if: { icon: GitBranch, tint: "indigo" },
  parallel: { icon: Split, tint: "indigo" },
  each: { icon: ListChecks, tint: "indigo" },
  repeat: { icon: Repeat, tint: "indigo" },
}
