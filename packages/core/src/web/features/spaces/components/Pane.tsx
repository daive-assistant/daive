import { useT } from "@daive/sdk/i18n/react"
import { IconButton } from "@daive/sdk/ui"
import { X } from "lucide-react"
import type { ReactNode } from "react"
import { SpacesWebMessages } from "../messages.ts"

/** The close button of a pane, given to what draws its own header too. */
export const ClosePane = ({ onClose }: { readonly onClose: () => void }) => {
  const t = useT(SpacesWebMessages)
  return <IconButton size="sm" icon={X} label={t("close")} onClick={onClose} />
}

/** The bar on top of a pane: what it is, then its buttons. */
export const PaneBar = ({
  icon,
  title,
  children,
}: {
  readonly icon: ReactNode
  readonly title: ReactNode
  readonly children?: ReactNode
}) => (
  <header className="flex h-12 shrink-0 items-center gap-2 border-b border-subtle pr-2 pl-4">
    {icon}
    <div className="flex min-w-0 flex-1 items-center gap-2">{title}</div>
    <div className="flex shrink-0 items-center gap-1">{children}</div>
  </header>
)
