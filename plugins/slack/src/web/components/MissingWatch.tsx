import { useT } from "@daive/sdk/i18n/react"
import { Banner, Page, PageHeader, PageNotFound } from "@daive/sdk/ui"
import { hrefOf, pluginRoute } from "@daive/sdk/web"
import { FileWarning, Hash } from "lucide-react"
import { SlackMessages } from "../../messages.ts"
import { SlackPlugin, type WatchesView } from "../../shared/index.ts"

const LIST_HREF = hrefOf(pluginRoute(SlackPlugin.id, "/"))

/** The page of a channel that has no watch to show: its file does not read, or I do not follow it. */
export const MissingWatch = ({ id, view }: { readonly id: string; readonly view: WatchesView }) => {
  const t = useT(SlackMessages)
  const breadcrumb = [{ label: t("title"), href: LIST_HREF }]
  const broken = view.unreadable.find((one) => one.id === id)
  if (broken === undefined) {
    return (
      <PageNotFound
        icon={Hash}
        title={t("page.notFollowed")}
        description={t("page.notFollowed.help")}
        breadcrumb={breadcrumb}
        back={{ label: t("page.back"), href: LIST_HREF }}
      />
    )
  }
  return (
    <Page
      header={<PageHeader size="detail" title={id} documentTitle={id} breadcrumb={breadcrumb} />}
    >
      <Banner tone="danger" icon={FileWarning}>
        <p>{t("watch.unreadable")}</p>
        <p className="font-mono text-mono-sm break-all">{broken.file}</p>
        <p className="text-small break-words">{broken.reason}</p>
      </Banner>
    </Page>
  )
}
