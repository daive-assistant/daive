import type { Subject } from "@daive/sdk/contracts"
import { KindIcon } from "@daive/sdk/ui"
import { useSubjectLook } from "@daive/sdk/web"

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
