import { useT } from "@daive/sdk/i18n/react"
import { DaiveLoader } from "@daive/sdk/ui"
import {
  ArrowDown,
  ArrowUp,
  Check,
  Circle,
  Dot,
  Equal,
  type LucideIcon,
  Moon,
  RotateCcw,
  X,
} from "lucide-react"
import { LoopsMessages } from "../../messages.ts"
import type { Look } from "../model/pulse.ts"

/** The icon of each look: never alone, its word goes beside it. */
export const LOOK_ICONS: Readonly<Record<Look, LucideIcon>> = {
  start: Circle,
  better: ArrowUp,
  same: Equal,
  worse: ArrowDown,
  nothing: Dot,
  did: ArrowUp,
  waits: Moon,
  failed: X,
  done: Check,
  working: DaiveLoader,
  newTack: RotateCcw,
}

/** The tone of each look's icon: a hint only, the word says it. */
export const LOOK_TONES: Readonly<Record<Look, string>> = {
  start: "text-secondary",
  better: "text-success",
  same: "text-secondary",
  worse: "text-warning",
  nothing: "text-disabled",
  did: "text-success",
  waits: "text-info",
  failed: "text-danger",
  done: "text-success",
  working: "text-accent",
  newTack: "text-accent",
}

/** The word of a look: `Better`, `Nothing new`, `Claude waits`. */
export const useLookWord = (): ((look: Look) => string) => {
  const t = useT(LoopsMessages)
  return (look) => t(`mark.${look}`)
}

/** A look, in icon and word: `▲ Better`. */
export const MarkView = ({
  look,
  iconOnly = false,
}: {
  readonly look: Look
  readonly iconOnly?: boolean
}) => {
  const word = useLookWord()
  const Icon = LOOK_ICONS[look]
  return (
    <span className="inline-flex items-center gap-1">
      <Icon aria-hidden className={`size-3.5 shrink-0 ${LOOK_TONES[look]}`} />
      {iconOnly ? <span className="sr-only">{word(look)}</span> : <span>{word(look)}</span>}
    </span>
  )
}
