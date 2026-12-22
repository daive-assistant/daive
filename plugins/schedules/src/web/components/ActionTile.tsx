import { parseSubjectKey } from "@daive/sdk/contracts"
import { useText } from "@daive/sdk/i18n/react"
import { KindIcon } from "@daive/sdk/ui"
import { useSubjectLook } from "@daive/sdk/web"
import { CalendarClock } from "lucide-react"
import type { ScheduleWorld } from "./world.ts"

/** The tile of a schedule: what it runs, or a calendar while nothing says it. */
export const ActionTile = ({
  action,
  world,
  size = 36,
}: {
  /** A `subjectKey`; `null` when its file does not read. */
  readonly action: string | null
  readonly world: ScheduleWorld
  readonly size?: 28 | 36
}) => {
  const text = useText()
  const lookOf = useSubjectLook()
  const subject = action === null ? null : parseSubjectKey(action)
  const info = action === null ? null : world.kindOf(action)
  const look = subject === null ? { icon: CalendarClock, tint: "violet" as const } : lookOf(subject)
  return (
    <KindIcon
      icon={look.icon}
      tint={look.tint}
      size={size}
      label={info === null ? (subject?.kind ?? "") : text(info.label)}
    />
  )
}
