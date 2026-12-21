import { useT } from "@daive/sdk/i18n/react"
import { type LucideIcon, StatusBadge, type Tone } from "@daive/sdk/ui"
import {
  Circle,
  CirclePause,
  FileWarning,
  FileX,
  FlaskConical,
  FolderX,
  Hand,
  OctagonAlert,
  RotateCcw,
  ShieldQuestionMark,
  TriangleAlert,
  Zap,
} from "lucide-react"
import { ScheduleMessages } from "../../messages.ts"
import type { ScheduleState } from "../model/state.ts"

/** Each state's icon and tone: never told by its tone alone, its word is beside it. */
export const STATE_LOOK: Readonly<
  Record<ScheduleState, { readonly icon: LucideIcon; readonly tone: Tone }>
> = {
  unreadable: { icon: FileWarning, tone: "danger" },
  gone: { icon: FileX, tone: "warning" },
  actionGone: { icon: TriangleAlert, tone: "warning" },
  needsFolder: { icon: FolderX, tone: "warning" },
  offHere: { icon: Circle, tone: "neutral" },
  paused: { icon: CirclePause, tone: "neutral" },
  needsApproval: { icon: ShieldQuestionMark, tone: "waiting" },
  fellBack: { icon: OctagonAlert, tone: "warning" },
  changed: { icon: RotateCcw, tone: "warning" },
  dryRun: { icon: FlaskConical, tone: "info" },
  asksFirst: { icon: Hand, tone: "neutral" },
  alone: { icon: Zap, tone: "working" },
}

/** Where a schedule stands: its icon, its word, its tone. */
export const StateBadge = ({ state }: { readonly state: ScheduleState }) => {
  const t = useT(ScheduleMessages)
  const look = STATE_LOOK[state]
  return <StatusBadge tone={look.tone} icon={look.icon} label={t(`state.${state}`)} />
}
