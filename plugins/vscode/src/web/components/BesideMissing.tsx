import { useT } from "@daive/sdk/i18n/react"
import { Button, EmptyState, IconButton } from "@daive/sdk/ui"
import { type SessionSideProps, useHost } from "@daive/sdk/web"
import { RegistryContext } from "@effect/atom-react"
import { Code, X } from "lucide-react"
import { useContext } from "react"
import { VsCodeMessages } from "../../messages.ts"
import { openAtOf, openEditor } from "../data/editors.ts"

/**
 * The side while nothing runs beside the conversation (code-server comes with a later step): what
 * it needs, and the folder opened in my own window instead.
 */
export const BesideMissing = ({ folder, open, onClose }: SessionSideProps) => {
  const t = useT(VsCodeMessages)
  const registry = useContext(RegistryContext)
  const host = useHost()
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-default px-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-small text-secondary">
          <Code aria-hidden className="size-3.5 shrink-0" />
          {folder}
        </span>
        <IconButton icon={X} label={t("side.close")} onClick={onClose} />
      </div>
      <EmptyState
        size="section"
        icon={Code}
        title={t("beside.missing")}
        description={t("beside.missingHelp")}
        primary={
          <Button
            variant="primary"
            onClick={() => openEditor(registry, host, folder, openAtOf(open), "window")}
          >
            {t("beside.openInMine")}
          </Button>
        }
      />
    </div>
  )
}
