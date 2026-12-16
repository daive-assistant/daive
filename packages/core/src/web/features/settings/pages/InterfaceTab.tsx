import { type Preferences, pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  InlineNotice,
  ListSkeleton,
  PreferenceCard,
  PreferenceRow,
  SavedMark,
  SegmentedControl,
} from "@daive/sdk/ui"
import { loadableOf, usePageContext } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { MonitorCog, Moon, Sun } from "lucide-react"
import { useState } from "react"
import { SettingsFrame } from "../components/SettingsFrame.tsx"
import { preferencesAtom, setPreferencesAtom } from "../data/preferences.ts"
import { SettingsWebMessages } from "../messages.ts"

type Theme = Preferences["theme"]

/**
 * The theme, once my preferences are read: saved on the server as I pick it, the interface then
 * following the saved one; "Saved" shows beside the control for two seconds.
 */
const ThemeForm = ({ preferences }: { readonly preferences: Preferences }) => {
  const t = useT(SettingsWebMessages)
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState<Theme | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)

  const change = async (theme: Theme) => {
    setPending(theme)
    const exit = await save({ payload: { patch: { theme } } })
    setPending(null)
    setFailed(Exit.isFailure(exit))
    if (Exit.isSuccess(exit)) setSavedAt(Date.now())
  }

  return (
    <>
      <PreferenceCard>
        <PreferenceRow
          title={t("theme")}
          description={t("themeHelp")}
          control={
            <>
              <SavedMark at={savedAt} label={t("saved")} />
              <SegmentedControl<Theme>
                aria-label={t("theme")}
                value={pending ?? preferences.theme}
                onChange={(theme) => void change(theme)}
                options={[
                  { value: "system", label: t("themeSystem"), icon: MonitorCog },
                  { value: "light", label: t("themeLight"), icon: Sun },
                  { value: "dark", label: t("themeDark"), icon: Moon },
                ]}
              />
            </>
          }
        />
      </PreferenceCard>
      {failed ? <InlineNotice tone="danger">{t("preferenceFailed")}</InlineNotice> : null}
    </>
  )
}

/** `#/settings/interface`: the theme, applied as soon as it is saved. */
const InterfaceTab = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("settings.interface") },
  })
  const t = useT(SettingsWebMessages)
  const preferences = useAtomValue(preferencesAtom)
  return (
    <SettingsFrame title={t("interface")} description={t("interfaceIntro")}>
      <AsyncContent
        state={loadableOf(preferences)}
        skeleton={<ListSkeleton rows={1} />}
        errorTitle={t("preferencesReadFailed")}
      >
        {(value) => <ThemeForm preferences={value} />}
      </AsyncContent>
    </SettingsFrame>
  )
}

export default InterfaceTab
