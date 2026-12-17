import type { Subject } from "@daive/sdk/contracts"
import { KindIcon, type LucideIcon, type Tint } from "@daive/sdk/ui"
import { useActionLooks } from "@daive/sdk/web"
import { MessagesSquare, Zap } from "lucide-react"
import { useCallback } from "react"
import { SESSION_ACTION_KIND } from "../model/launchModel.ts"

/** How a kind of action looks: its icon and its tint. */
export interface SubjectLook {
  readonly icon: LucideIcon
  readonly tint: Tint
}

/** The core's own session kind, in the one accent: its icon tells it apart, not a second colour. */
const SESSION_LOOK: SubjectLook = { icon: MessagesSquare, tint: "violet" }

/** The look of a kind of action; a plugin's kind gives its own (`actionLooks`). */
export const useKindLook = (): ((kind: string) => SubjectLook) => {
  const actionLooks = useActionLooks()
  return useCallback(
    (kind: string) => {
      if (kind === SESSION_ACTION_KIND) return SESSION_LOOK
      const look = actionLooks.get(kind)?.value
      return { icon: look?.icon ?? Zap, tint: look?.tint ?? "violet" }
    },
    [actionLooks],
  )
}

/** The look of what a subject launches. */
export const useSubjectLook = (): ((subject: Subject) => SubjectLook) => {
  const lookOf = useKindLook()
  return useCallback((subject: Subject) => lookOf(subject.kind), [lookOf])
}

/** The tile of what is launched, in a dialog's or a page's header (36 px) or a row (16, 20). */
export const SubjectTile = ({
  subject,
  label,
  size = 36,
  title,
}: {
  readonly subject: Subject
  /** The kind's name, for screen readers ("Session"). */
  readonly label: string
  readonly size?: 16 | 20 | 24 | 28 | 36
  readonly title?: string | undefined
}) => {
  const look = useSubjectLook()(subject)
  return <KindIcon icon={look.icon} tint={look.tint} size={size} label={label} title={title} />
}
