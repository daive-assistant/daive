import { isInMenus } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { Switch } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"

export interface InMenusSwitchProps {
  /** `inMenus` of the action's file: its targets offer it unless it is `false`. */
  readonly value: boolean | undefined
  /** The choice, which `withInMenus` writes in the file. */
  readonly onChange: (inMenus: boolean) => void
}

/** Whether an action's targets offer it, or only what names it launches it (`ActionDef.inMenus`). */
export const InMenusSwitch = ({ value, onChange }: InMenusSwitchProps) => {
  const t = useT(SdkWebMessages)
  const on = isInMenus({ inMenus: value })
  return (
    <Switch
      checked={on}
      onChange={onChange}
      label={t("inMenus.label")}
      description={on ? t("inMenus.on") : t("inMenus.off")}
    />
  )
}
