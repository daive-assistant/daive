import type { FiringStatus, RuleMode } from "@daive/sdk/contracts"
import type { LucideIcon, Tone } from "@daive/sdk/ui"
import { CircleSlash, Hand, LoaderCircle, Play, Zap } from "lucide-react"

/** How a firing's status looks: an icon and a tone, beside its words (never the color alone). */
export const FIRING_LOOKS: Readonly<
  Record<FiringStatus, { readonly icon: LucideIcon; readonly tone: Tone }>
> = {
  launching: { icon: LoaderCircle, tone: "working" },
  launched: { icon: Play, tone: "success" },
  queued: { icon: Hand, tone: "waiting" },
  skipped: { icon: CircleSlash, tone: "neutral" },
}

/** The icon of a rule's mode: a hand when it asks me first, a bolt when it starts alone. */
export const MODE_ICONS: Readonly<Record<RuleMode, LucideIcon>> = {
  queue: Hand,
  auto: Zap,
}
