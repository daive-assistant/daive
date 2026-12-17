import { pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { AsyncContent, Button, ListSkeleton } from "@daive/sdk/ui"
import { hrefOf, loadableOf, usePageContext } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Zap } from "lucide-react"
import { preferencesAtom, SettingsFrame } from "../../settings/index.ts"
import { AutomationLimits } from "../components/AutomationLimits.tsx"
import { AutomationsWebMessages } from "../messages.ts"

/**
 * `#/settings/automations`: the pause of every automation and the caps that hold a rule back from
 * starting alone. The automations themselves are on their page.
 */
const AutomationsSettingsTab = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("settings.automations") },
  })
  const t = useT(AutomationsWebMessages)
  const preferences = useAtomValue(preferencesAtom)
  return (
    <SettingsFrame
      title={t("limits.title")}
      description={t("limits.intro")}
      actions={
        <Button variant="secondary" size="sm" icon={Zap} href={hrefOf("/automations")}>
          {t("limits.seeAutomations")}
        </Button>
      }
    >
      <AsyncContent
        state={loadableOf(preferences)}
        skeleton={<ListSkeleton rows={3} />}
        errorTitle={t("limits.readFailed")}
      >
        {(value) => <AutomationLimits preferences={value} />}
      </AsyncContent>
    </SettingsFrame>
  )
}

export default AutomationsSettingsTab
