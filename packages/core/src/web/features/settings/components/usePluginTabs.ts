import { useSlots } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useMemo } from "react"
import { pluginSettingsAtom } from "../data/pluginSettings.ts"

/**
 * The plugins that have a tab under Settings › Plugins: they declare settings or bring their own
 * `settingsSection`. `null` while the settings are read.
 */
export const usePluginTabs = (): ReadonlySet<string> | null => {
  const settings = useAtomValue(pluginSettingsAtom)
  const { settingsSections } = useSlots()
  return useMemo(
    () =>
      AsyncResult.isSuccess(settings)
        ? new Set([...settings.value.map((tab) => tab.plugin), ...settingsSections.keys()])
        : null,
    [settings, settingsSections],
  )
}
