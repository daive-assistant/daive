import { useT } from "@daive/sdk/i18n/react"
import { IconButton, KindIcon } from "@daive/sdk/ui"
import { X } from "lucide-react"
import type { ReactNode } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { CardLook } from "./canvasNodes.ts"

/** The panel on the right of the canvas: what it is about, its buttons, and what scrolls in it. */
export const InspectorPanel = ({
  label,
  look,
  title,
  subtitle,
  actions,
  children,
  footer,
  onClose,
}: {
  readonly label: string
  readonly look: CardLook
  readonly title: string
  /** The step's id, or its key in a run. */
  readonly subtitle?: string | undefined
  readonly actions?: ReactNode
  readonly children: ReactNode
  readonly footer?: ReactNode
  readonly onClose: () => void
}) => {
  const t = useT(WorkflowsMessages)
  return (
    <aside
      aria-label={label}
      className="flex h-full min-h-0 flex-col border-l border-subtle bg-surface"
    >
      <header className="flex items-center gap-2.5 border-b border-subtle px-4 py-3">
        <KindIcon icon={look.icon} tint={look.tint} size={32} label={title} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-heading text-primary" title={title}>
            {title}
          </h2>
          {subtitle === undefined ? null : (
            <code className="block truncate font-mono text-mono-sm text-tertiary">{subtitle}</code>
          )}
        </div>
        {actions}
        <IconButton icon={X} label={t("editor.close")} onClick={onClose} />
      </header>
      {children}
      {footer === undefined ? null : (
        <footer className="flex items-center justify-end gap-2 border-t border-subtle px-3 py-2">
          {footer}
        </footer>
      )}
    </aside>
  )
}
