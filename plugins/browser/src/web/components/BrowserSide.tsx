import { useT } from "@daive/sdk/i18n/react"
import { IconButton } from "@daive/sdk/ui"
import { navigate, pluginRoute, type SessionSideProps } from "@daive/sdk/web"
import { Maximize2, X } from "lucide-react"
import { BrowserMessages } from "../../messages.ts"
import { PLUGIN_ID } from "../../shared/index.ts"
import { BrowserView } from "./BrowserView.tsx"

/** The full page of the browser of `session`. */
export const fullPageOf = (session: string): string =>
  `${pluginRoute(PLUGIN_ID)}/s/${encodeURIComponent(session)}`

/** Beside the conversation. Closing it keeps the browser running. */
export const BrowserSide = ({ session, onClose }: SessionSideProps) => {
  const t = useT(BrowserMessages)
  return (
    <BrowserView
      session={session.id}
      actions={
        <>
          <IconButton
            size="sm"
            icon={Maximize2}
            label={t("side.full")}
            onClick={() => navigate(fullPageOf(session.id))}
          />
          <IconButton size="sm" icon={X} label={t("side.close")} onClick={onClose} />
        </>
      }
    />
  )
}
