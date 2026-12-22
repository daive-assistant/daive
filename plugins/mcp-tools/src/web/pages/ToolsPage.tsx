import { useText } from "@daive/sdk/i18n/react"
import { EmptyState, Page, PageHeader } from "@daive/sdk/ui"
import { Wrench } from "lucide-react"
import { ToolsMessages } from "../../messages.ts"

export const ToolsPage = () => {
  const text = useText()
  return (
    <Page>
      <PageHeader
        title={text(ToolsMessages.text("page.title"))}
        documentTitle={text(ToolsMessages.text("page.title"))}
        description={text(ToolsMessages.text("page.description"))}
      />
      <EmptyState icon={Wrench} title={text(ToolsMessages.text("page.title"))} />
    </Page>
  )
}
