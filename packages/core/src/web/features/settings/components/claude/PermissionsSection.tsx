import { useT } from "@daive/sdk/i18n/react"
import { Badge, GroupLabel, InlineStatus, RadioGroup } from "@daive/sdk/ui"
import {
  Ban,
  ClipboardList,
  FilePen,
  Hand,
  type LucideIcon,
  ShieldOff,
  WandSparkles,
} from "lucide-react"
import { useId } from "react"
import { SETTINGS } from "../../model/claudeCatalog.ts"
import { CLAUDE_DEFAULT, permissionsOf, permissionsPatch } from "../../model/claudeSettings.ts"
import { ClaudeWebMessages } from "./messages.ts"
import { RulesManager } from "./RulesManager.tsx"
import { SettingGroups } from "./SettingGroups.tsx"
import { type Saved, useImmediatePatch } from "./useClaudeSave.ts"

/** The modes `permissions.defaultMode` takes, the safest first. */
const MODES = [
  { value: "default", icon: Hand },
  { value: "acceptEdits", icon: FilePen },
  { value: "plan", icon: ClipboardList },
  { value: "auto", icon: WandSparkles },
  { value: "dontAsk", icon: Ban },
  { value: "bypassPermissions", icon: ShieldOff },
] as const satisfies ReadonlyArray<{ value: string; icon: LucideIcon }>

const MODE_KEYS = {
  default: ["mode_default", "mode_defaultHelp"],
  acceptEdits: ["mode_acceptEdits", "mode_acceptEditsHelp"],
  plan: ["mode_plan", "mode_planHelp"],
  auto: ["mode_auto", "mode_autoHelp"],
  dontAsk: ["mode_dontAsk", "mode_dontAskHelp"],
  bypassPermissions: ["mode_bypassPermissions", "mode_bypassPermissionsHelp"],
} as const

type Mode = (typeof MODES)[number]["value"]

/** The mode a session starts in: cards, saved at once; "Ask me" is Claude Code's default. */
const ModePicker = ({ saved }: { readonly saved: Saved }) => {
  const t = useT(ClaudeWebMessages)
  const id = useId()
  const { state, send } = useImmediatePatch(saved)
  const current = permissionsOf(saved.document).defaultMode
  const value = current === CLAUDE_DEFAULT ? "default" : current
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <GroupLabel as="h3" id={id} hint={t("modeHelp")}>
          {t("modeTitle")}
        </GroupLabel>
        <InlineStatus state={state} />
      </div>
      <RadioGroup<string>
        variant="cards"
        columns={3}
        aria-labelledby={id}
        value={value}
        onChange={(next) =>
          void send(
            permissionsPatch(saved.document, {
              defaultMode: next === "default" ? CLAUDE_DEFAULT : next,
            }),
          )
        }
        options={[
          ...MODES.map((mode) => ({
            value: mode.value,
            icon: mode.icon,
            label: t(MODE_KEYS[mode.value as Mode][0]),
            description: t(MODE_KEYS[mode.value as Mode][1]),
            ...(mode.value === "bypassPermissions"
              ? {
                  aside: (
                    <Badge tone="danger" variant="soft">
                      {t("modeRisky")}
                    </Badge>
                  ),
                }
              : {}),
          })),
          // A mode of a newer Claude Code the tab does not know yet.
          ...(MODES.some((mode) => mode.value === value)
            ? []
            : [{ value, label: <span className="font-mono">{value}</span> }]),
        ]}
      />
    </section>
  )
}

/** Permissions: the mode at start, the rules, then what goes with them. */
export const PermissionsSection = ({ saved }: { readonly saved: Saved }) => {
  const t = useT(ClaudeWebMessages)
  const id = useId()
  return (
    <div className="flex flex-col gap-8">
      <ModePicker saved={saved} />
      <section className="flex flex-col gap-2" aria-labelledby={id}>
        <GroupLabel as="h3" id={id} hint={t("rulesHelp")}>
          {t("rules")}
        </GroupLabel>
        <RulesManager saved={saved} />
      </section>
      <SettingGroups
        saved={saved}
        settings={SETTINGS.filter((one) => one.section === "permissions")}
      />
    </div>
  )
}
