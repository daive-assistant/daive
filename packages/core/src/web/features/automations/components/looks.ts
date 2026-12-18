import type { FiringStatus, RuleMode, RuleStanding } from "@daive/sdk/contracts"
import type { LucideIcon, Tone } from "@daive/sdk/ui"
import { CircleHelp, CircleSlash, Hand, LoaderCircle, Play, RotateCcw, Zap } from "lucide-react"

/** How a firing's status looks: an icon and a tone, beside its words (never the color alone). */
export const FIRING_LOOKS: Readonly<
  Record<FiringStatus, { readonly icon: LucideIcon; readonly tone: Tone }>
> = {
  launching: { icon: LoaderCircle, tone: "working" },
  launched: { icon: Play, tone: "success" },
  queued: { icon: Hand, tone: "waiting" },
  skipped: { icon: CircleSlash, tone: "neutral" },
}

/**
 * The icon of where a rule stands, beside its words: a hand when it asks me first, a bolt when it
 * starts alone, a turning arrow when it asks me again (changed since my yes), a question when its
 * action is not known to Daive now.
 */
export const STANDING_ICONS: Readonly<Record<RuleStanding, LucideIcon>> = {
  ask: Hand,
  alone: Zap,
  changed: RotateCcw,
  unknown: CircleHelp,
}

/** The icon of how a rule starts, as I choose it: a hand, or a bolt. */
export const MODE_ICONS: Readonly<Record<RuleMode, LucideIcon>> = {
  ask: STANDING_ICONS.ask,
  alone: STANDING_ICONS.alone,
}
