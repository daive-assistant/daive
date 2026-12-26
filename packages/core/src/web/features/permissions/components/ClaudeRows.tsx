import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { hrefOf, usePluginName } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  claudeSettingsAtom,
  permissionsOf,
  preferencesAtom,
  SessionModeSelect,
} from "../../settings/index.ts"
import { PermissionsWebMessages } from "../messages.ts"
import { Locked, Row } from "./Row.tsx"

/** The rules, in Settings › Claude Code. */
const CLAUDE_RULES = "/settings/claude?section=permissions"

/** The permission mode of a new session: the same preference as in Settings › Sessions. */
export const ModeRow = () => {
  const t = useT(PermissionsWebMessages)
  const preferences = useAtomValue(preferencesAtom)
  return (
    <Row
      title={t("mode")}
      description={t("mode.help")}
      control={
        AsyncResult.isSuccess(preferences) ? (
          <SessionModeSelect preferences={preferences.value} />
        ) : undefined
      }
    />
  )
}

/** How many rules Claude Code's own settings hold, and the way to them. */
export const ClaudeRulesRow = () => {
  const t = useT(PermissionsWebMessages)
  const settings = useAtomValue(claudeSettingsAtom)
  const state = AsyncResult.isSuccess(settings) ? settings.value.state : null
  const rules = state?._tag === "Present" ? permissionsOf(state.document) : null
  return (
    <Row
      title={t("rules")}
      description={
        rules === null
          ? t("rules.unread")
          : t("rules.help", {
              allow: rules.allow.length,
              ask: rules.ask.length,
              deny: rules.deny.length,
            })
      }
      control={
        <Button size="sm" variant="secondary" href={hrefOf(CLAUDE_RULES)}>
          {t("rules.open")}
        </Button>
      }
    />
  )
}

/** What Claude does on the outside services: said, since nothing lets one leave without me. */
export const OperationsRow = ({
  count,
  plugins,
}: {
  readonly count: number
  readonly plugins: ReadonlyArray<string>
}) => {
  const t = useT(PermissionsWebMessages)
  const f = useFormatters()
  const pluginName = usePluginName()
  return (
    <Row
      title={t("operations")}
      description={t("operations.help", { count, plugins: f.list(plugins.map(pluginName)) })}
      control={<Locked>{t("always")}</Locked>}
    />
  )
}
