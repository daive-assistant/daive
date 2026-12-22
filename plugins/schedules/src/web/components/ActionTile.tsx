import { useText } from "@daive/sdk/i18n/react"
import { KindIcon, type LucideIcon, type Tint } from "@daive/sdk/ui"
import { SESSION_ACTION_KIND, useActionLooks } from "@daive/sdk/web"
import { CalendarClock, MessagesSquare, Zap } from "lucide-react"
import type { ScheduleWorld } from "./world.ts"

/** The icon and tint of a kind of action, as its plugin gives them. */
export const useKindLook = (): ((kind: string) => {
  readonly icon: LucideIcon
  readonly tint: Tint
}) => {
  const looks = useActionLooks()
  return (kind) => {
    if (kind === SESSION_ACTION_KIND) return { icon: MessagesSquare, tint: "violet" }
    const look = looks.get(kind)?.value
    return { icon: look?.icon ?? Zap, tint: look?.tint ?? "violet" }
  }
}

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
  const lookOf = useKindLook()
  const kind = action === null ? null : (action.split(":")[0] ?? "")
  const info = action === null ? null : world.kindOf(action)
  const look = kind === null ? { icon: CalendarClock, tint: "violet" as const } : lookOf(kind)
  return (
    <KindIcon
      icon={look.icon}
      tint={look.tint}
      size={size}
      label={info === null ? (kind ?? "") : text(info.label)}
    />
  )
}
