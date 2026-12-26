import { type RuleView, ruleKeyOf } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Badge, Button, Dialog, InlineStatus, SegmentedControl } from "@daive/sdk/ui"
import { AloneSwitch, usePluginName } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Hand, Zap } from "lucide-react"
import { useState } from "react"
import { askFirstAtom } from "../data/permissions.ts"
import { PermissionsWebMessages } from "../messages.ts"
import { Row } from "./Row.tsx"
import { useChange } from "./useChange.tsx"

/** The page where I edit `rule`: mine on its own, a plugin's where the plugin says. */
const routeOfRule = (rule: RuleView): string | undefined =>
  rule.owner === "core" ? `/automations/${encodeURIComponent(rule.id)}` : rule.editor

/**
 * An automation: Ask takes my yes back at once; Auto opens what would start alone, since my yes is
 * for what I saw (`AloneSwitch`).
 */
export const RuleRow = ({
  rule,
  title,
  action,
}: {
  readonly rule: RuleView
  readonly title: string
  readonly action: string
}) => {
  const t = useT(PermissionsWebMessages)
  const pluginName = usePluginName()
  const [open, setOpen] = useState(false)
  const ask = useAtomSet(askFirstAtom(ruleKeyOf(rule)), { mode: "promiseExit" })
  const { state, pending, change } = useChange((_: "ask") =>
    ask({ owner: rule.owner, rule: rule.id }),
  )
  const shown =
    pending ?? (rule.standing === "alone" ? "auto" : rule.standing === "shadow" ? "" : "ask")
  return (
    <Row
      title={title}
      route={routeOfRule(rule)}
      mark={
        <>
          {rule.enabled ? null : <Badge>{t("paused")}</Badge>}
          {rule.standing === "shadow" ? <Badge>{t("dryRun")}</Badge> : null}
          {rule.standing === "changed" ? <Badge tone="waiting">{t("toReview")}</Badge> : null}
        </>
      }
      description={
        rule.standing === "changed"
          ? t("ruleChanged")
          : rule.owner === "core"
            ? t("starts", { action })
            : t("startsFor", { action, plugin: pluginName(rule.owner) })
      }
      control={
        <>
          <InlineStatus state={state} />
          <SegmentedControl
            aria-label={`${title}: ${t("start")}`}
            size="sm"
            value={shown}
            onChange={(next) => (next === "auto" ? setOpen(true) : void change("ask"))}
            options={[
              { value: "ask", label: t("ask"), icon: Hand, disabled: pending !== null },
              {
                value: "auto",
                label: t("auto"),
                icon: Zap,
                disabled: pending !== null || rule.sight === null,
                ...(rule.sight === null ? { hint: t("ruleGone") } : {}),
              },
            ]}
          />
        </>
      }
    >
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("aloneTitle", { rule: title })}
        footer={<Button onClick={() => setOpen(false)}>{t("done")}</Button>}
      >
        <AloneSwitch owner={rule.owner} rule={rule.id} />
      </Dialog>
    </Row>
  )
}
