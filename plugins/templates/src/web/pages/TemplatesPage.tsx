import { useText } from "@daive/sdk/i18n/react"
import { EmptyState, Page, PageHeader } from "@daive/sdk/ui"
import { LayoutTemplate } from "lucide-react"
import { TemplatesMessages } from "../../messages.ts"

export const TemplatesPage = () => {
  const text = useText()
  return (
    <Page>
      <PageHeader
        title={text(TemplatesMessages.text("page.title"))}
        documentTitle={text(TemplatesMessages.text("page.title"))}
        description={text(TemplatesMessages.text("page.description"))}
      />
      <EmptyState icon={LayoutTemplate} title={text(TemplatesMessages.text("page.title"))} />
    </Page>
  )
}
