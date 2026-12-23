import type { LucideIcon, Tint } from "@daive/sdk/ui"
import {
  Bot,
  Braces,
  Code,
  GitBranch,
  Hourglass,
  ListChecks,
  MessageCircleQuestionMark,
  Play,
  Radio,
  Repeat,
  Split,
} from "lucide-react"
import type { GraphNode } from "../model/graph.ts"

/** How a card of each kind looks on the canvas, and the frame of a block. */
export const CARD_LOOKS: Readonly<
  Record<GraphNode["kind"], { readonly icon: LucideIcon; readonly tint: Tint }>
> = {
  start: { icon: Play, tint: "emerald" },
  action: { icon: Bot, tint: "violet" },
  function: { icon: Braces, tint: "rose" },
  code: { icon: Code, tint: "violet" },
  event: { icon: Radio, tint: "sky" },
  ask: { icon: MessageCircleQuestionMark, tint: "amber" },
  wait: { icon: Hourglass, tint: "sky" },
  if: { icon: GitBranch, tint: "indigo" },
  parallel: { icon: Split, tint: "indigo" },
  each: { icon: ListChecks, tint: "indigo" },
  repeat: { icon: Repeat, tint: "indigo" },
}
