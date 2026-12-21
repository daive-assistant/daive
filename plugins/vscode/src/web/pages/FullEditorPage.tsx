import { useT } from "@daive/sdk/i18n/react"
import { EmptyState, IconButton } from "@daive/sdk/ui"
import { navigate, useHost, useQuery } from "@daive/sdk/web"
import { RegistryContext } from "@effect/atom-react"
import { ArrowLeft, Code, ExternalLink } from "lucide-react"
import { useContext } from "react"
import { VsCodeMessages } from "../../messages.ts"
import { BesideBody } from "../components/BesideSide.tsx"
import { openEditor } from "../data/editors.ts"
import { sessionRouteOf } from "../model/asks.ts"

/**
 * VS Code in full screen (`/p/vscode?folder=…`): the same frame as beside the conversation, grown,
 * never loaded again. `&from=` names the session it came from, where `⌘E` and the bar go back.
 * Without a folder, where to open one.
 */
export const FullEditorPage = () => {
  const t = useT(VsCodeMessages)
  const query = useQuery()
  const registry = useContext(RegistryContext)
  const host = useHost()
  const folder = query.get("folder")
  const from = query.get("from")
  if (folder === null || folder === "") {
    return <EmptyState size="hero" icon={Code} title={t("full.empty")} />
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-default px-3">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {from === null ? null : (
            <IconButton
              size="sm"
              icon={ArrowLeft}
              label={t("side.back")}
              onClick={() => navigate(sessionRouteOf(from))}
            />
          )}
          <span className="truncate font-mono text-small text-secondary">{folder}</span>
        </span>
        <IconButton
          size="sm"
          icon={ExternalLink}
          label={t("side.window")}
          onClick={() => openEditor(registry, host, folder, null, "window")}
        />
      </div>
      <BesideBody folder={folder} open={null} />
    </div>
  )
}
