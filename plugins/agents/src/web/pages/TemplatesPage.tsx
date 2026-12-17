import { pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, Page, PageHeader } from "@daive/sdk/ui"
import { hrefOf, usePageContext } from "@daive/sdk/web"
import { Plus } from "lucide-react"
import { AgentMessages } from "../../messages.ts"
import { TemplateGallery } from "../components/TemplateGallery.tsx"
import { PLUGIN_ID } from "../data/atoms.ts"
import { listRoute, newRoute } from "../routes.ts"

/** `/p/agents/templates`: the templates this project can use, to copy into an agent of my own. */
export const TemplatesPage = () => {
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("templates") },
  })
  const t = useT(AgentMessages)
  return (
    <Page
      header={
        <PageHeader
          title={t("templates.title")}
          documentTitle={t("templates.title")}
          size="detail"
          breadcrumb={[{ label: t("page.title"), href: hrefOf(listRoute()) }]}
          description={t("templates.description")}
          actions={
            <Button variant="secondary" icon={Plus} href={hrefOf(newRoute())}>
              {t("page.new")}
            </Button>
          }
        />
      }
    >
      <TemplateGallery />
    </Page>
  )
}
