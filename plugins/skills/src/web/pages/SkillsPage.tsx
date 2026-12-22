import { useText } from "@daive/sdk/i18n/react"
import { EmptyState, Page, PageHeader } from "@daive/sdk/ui"
import { Sparkles } from "lucide-react"
import { SkillsMessages } from "../../messages.ts"

export const SkillsPage = () => {
  const text = useText()
  return (
    <Page>
      <PageHeader
        title={text(SkillsMessages.text("page.title"))}
        documentTitle={text(SkillsMessages.text("page.title"))}
        description={text(SkillsMessages.text("page.description"))}
      />
      <EmptyState icon={Sparkles} title={text(SkillsMessages.text("page.title"))} />
    </Page>
  )
}
