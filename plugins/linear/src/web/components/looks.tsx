import { useT } from "@daive/sdk/i18n/react"
import { Chip, PriorityIcon, TONE_DOT_TEXT, type Tone, tintOf } from "@daive/sdk/ui"
import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  Inbox,
  type LucideIcon,
} from "lucide-react"
import { LinearMessages } from "../../messages.ts"
import type { Issue, StateType } from "../../shared/model.ts"

/**
 * How Linear's states and priorities look here: a shape per state type, a word and a tone, never
 * Linear's own colors. The theme's tokens only.
 */

/** Each state type its own shape, so that it is never told by color alone. */
export const STATE_LOOKS: Readonly<
  Record<StateType, { readonly icon: LucideIcon; readonly tone: Tone }>
> = {
  triage: { icon: Inbox, tone: "waiting" },
  backlog: { icon: CircleDashed, tone: "neutral" },
  unstarted: { icon: Circle, tone: "neutral" },
  started: { icon: CircleDot, tone: "working" },
  completed: { icon: CircleCheck, tone: "success" },
  canceled: { icon: CircleX, tone: "neutral" },
}

/** A state: its type's shape and tone, and its name in its team. */
export const StateLabel = ({ state }: { readonly state: Issue["state"] }) => {
  const look = STATE_LOOKS[state.type]
  const Icon = look.icon
  return (
    <span className="inline-flex items-center gap-1.5 text-secondary text-sm">
      <Icon className={`size-3.5 shrink-0 ${TONE_DOT_TEXT[look.tone]}`} aria-hidden />
      <span>{state.name}</span>
    </span>
  )
}

const PRIORITY_KEYS = [
  "priority.none",
  "priority.urgent",
  "priority.high",
  "priority.medium",
  "priority.low",
] as const

/** An issue's priority, drawn as v0 draws it and named. */
export const Priority = ({ priority }: { readonly priority: Issue["priority"] }) => {
  const t = useT(LinearMessages)
  return <PriorityIcon priority={priority} label={t(PRIORITY_KEYS[priority])} />
}

/** An issue's labels, each tinted by its name, never by Linear's color. */
export const Labels = ({ labels }: { readonly labels: Issue["labels"] }) =>
  labels.length === 0 ? null : (
    <span className="inline-flex flex-wrap gap-1">
      {labels.map((label) => (
        <Chip key={label.id} tint={tintOf(label.name)}>
          {label.name}
        </Chip>
      ))}
    </span>
  )
