import type { PermissionMode, Preferences } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { InlineStatus, Select } from "@daive/sdk/ui"
import { SettingsWebMessages } from "../messages.ts"
import { useImmediate } from "./useImmediate.tsx"

const MODES = {
  default: "modeDefault",
  acceptEdits: "modeAcceptEdits",
  plan: "modePlan",
  auto: "modeAuto",
} as const satisfies Readonly<Record<PermissionMode, string>>

const ORDER: ReadonlyArray<PermissionMode> = ["default", "acceptEdits", "plan", "auto"]

/** The permission mode a new session starts in, saved as soon as it is chosen. */
export const SessionModeSelect = ({ preferences }: { readonly preferences: Preferences }) => {
  const t = useT(SettingsWebMessages)
  const mode = useImmediate<PermissionMode>(preferences, (permissionMode) => ({ permissionMode }))
  return (
    <>
      <InlineStatus state={mode.state} />
      <Select<PermissionMode>
        aria-label={t("permissionMode")}
        value={mode.pending ?? preferences.sessions.permissionMode}
        onChange={(next) => void mode.change(next)}
        options={ORDER.map((value) => ({ value, label: t(MODES[value]) }))}
        className="w-64"
      />
    </>
  )
}
