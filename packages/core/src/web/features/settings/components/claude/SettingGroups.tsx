import { GroupLabel, PreferenceCard } from "@daive/sdk/ui"
import { useId } from "react"
import { SETTINGS, type SettingSpec } from "../../model/claudeCatalog.ts"
import { useClaudeLabels } from "./labels.ts"
import { SettingRow } from "./SettingRow.tsx"
import type { Saved } from "./useClaudeSave.ts"

/** A group of rows under its title. */
export const SettingGroup = ({
  saved,
  title,
  settings,
}: {
  readonly saved: Saved
  readonly title: string
  readonly settings: ReadonlyArray<SettingSpec>
}) => {
  const id = useId()
  if (settings.length === 0) return null
  return (
    <section className="flex flex-col gap-2">
      <GroupLabel as="h3" id={id}>
        {title}
      </GroupLabel>
      <PreferenceCard aria-labelledby={id}>
        {settings.map((setting) => (
          <SettingRow key={setting.path.join(".")} saved={saved} setting={setting} />
        ))}
      </PreferenceCard>
    </section>
  )
}

/** The rows of `settings` in their groups (`g_<group>`), in the catalog's order. */
export const SettingGroups = ({
  saved,
  settings = SETTINGS,
}: {
  readonly saved: Saved
  readonly settings?: ReadonlyArray<SettingSpec>
}) => {
  const labels = useClaudeLabels()
  const groups = [...new Set(settings.map((one) => one.group))]
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <SettingGroup
          key={group}
          saved={saved}
          title={labels.message(`g_${group}`, group)}
          settings={settings.filter((one) => one.group === group)}
        />
      ))}
    </div>
  )
}
