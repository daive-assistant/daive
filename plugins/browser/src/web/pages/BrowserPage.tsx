import { useT } from "@daive/sdk/i18n/react"
import { IconButton } from "@daive/sdk/ui"
import { navigate, type PageProps } from "@daive/sdk/web"
import { ArrowLeft } from "lucide-react"
import { BrowserMessages } from "../../messages.ts"
import { BrowserView } from "../components/BrowserView.tsx"

/** The browser of a session on a page of its own. */
export const BrowserPage = ({ params }: PageProps) => {
  const t = useT(BrowserMessages)
  const session = params.session ?? ""
  return (
    <BrowserView
      session={session}
      actions={
        <IconButton
          size="sm"
          icon={ArrowLeft}
          label={t("side.back")}
          onClick={() => navigate(`/sessions/${encodeURIComponent(session)}`)}
        />
      }
    />
  )
}
