import type { Text, WorkState } from "../contracts/index.ts"
import { useText } from "../i18n/react.tsx"
import { type LucideIcon, TONE_DOT_TEXT, Tooltip } from "../ui/index.ts"
import { markWordOf, WORK_LOOK } from "./workLook.ts"

/**
 * A state's mark: its icon in its tone, and its word. `word`, `icon`: more precise for the same
 * state ("Preparing", a question), never another tone; `iconOnly`: the word is then its
 * accessible name and its tooltip; `still`: the icon does not turn, something else on the page
 * already does.
 */
export interface StateMarkProps {
  readonly state: WorkState
  readonly word?: Text | undefined
  readonly icon?: LucideIcon | undefined
  readonly iconOnly?: boolean | undefined
  readonly still?: boolean | undefined
  /** `sm` in a dense line (a menu, a turn's line), `md` elsewhere. */
  readonly size?: "sm" | "md" | undefined
}

/**
 * The state of a session, a run or a step, the same everywhere: one icon, one tone, one word; a
 * working one turns. Never told by its color alone: the word is shown, or names the icon.
 */
export const StateMark = ({
  state,
  word,
  icon,
  iconOnly = false,
  still = false,
  size = "md",
}: StateMarkProps) => {
  const text = useText()
  const look = WORK_LOOK[state]
  const Icon = icon ?? look.icon
  const label = text(markWordOf({ state, word }))
  const turns = state === "working" && icon === undefined && !still
  const glyph = (
    <Icon
      aria-hidden
      className={`shrink-0 ${size === "sm" ? "size-3.5" : "size-4"} ${TONE_DOT_TEXT[look.tone]} ${turns ? "motion-safe:animate-spin" : ""}`}
    />
  )
  if (iconOnly) {
    return (
      <Tooltip content={label}>
        <span role="img" aria-label={label} data-state={state} className="inline-flex shrink-0">
          {glyph}
        </span>
      </Tooltip>
    )
  }
  return (
    <span
      data-state={state}
      className="inline-flex shrink-0 items-center gap-1.5 text-small font-medium whitespace-nowrap text-secondary"
    >
      {glyph}
      {label}
    </span>
  )
}
