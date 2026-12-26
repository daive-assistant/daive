import { useT } from "@daive/sdk/i18n/react"
import { Card, GroupLabel } from "@daive/sdk/ui"
import { useId } from "react"
import { PermissionsWebMessages } from "../messages.ts"
import type { PermissionRow, PermissionSection } from "../model/sections.ts"
import { ClaudeRulesRow, ModeRow, OperationsRow } from "./ClaudeRows.tsx"
import { ReadsRow, SecretsRow } from "./DataRows.tsx"
import { HolderRow } from "./HolderRow.tsx"
import { RuleRow } from "./RuleRow.tsx"
import { SettingRow } from "./SettingRow.tsx"

const RowOf = ({ row: { title, body } }: { readonly row: PermissionRow }) => {
  switch (body.kind) {
    case "mode":
      return <ModeRow />
    case "claudeRules":
      return <ClaudeRulesRow />
    case "operations":
      return <OperationsRow count={body.count} plugins={body.plugins} />
    case "setting":
      return <SettingRow tab={body.tab} field={body.field} value={body.value} />
    case "holder":
      return (
        <HolderRow owner={body.owner} book={body.book} holder={body.holder} found={body.found} />
      )
    case "rule":
      return <RuleRow rule={body.rule} title={title} action={body.action} />
    case "reads":
      return <ReadsRow title={title} reads={body.reads} />
    case "secrets":
      return <SecretsRow />
  }
}

/** What acts of one kind: its name, what it is, then a line each. */
export const SectionCard = ({ section }: { readonly section: PermissionSection }) => {
  const t = useT(PermissionsWebMessages)
  const title = useId()
  return (
    <section aria-labelledby={title} className="flex min-w-0 flex-col gap-2">
      <GroupLabel id={title} count={section.rows.length || undefined}>
        {section.title}
      </GroupLabel>
      <p className="max-w-prose text-small text-secondary">{section.help}</p>
      {section.rows.length === 0 ? null : (
        <Card padding="none">
          <ul className="flex min-w-0 flex-col divide-y divide-subtle">
            {section.rows.map((row) => (
              <RowOf key={row.key} row={row} />
            ))}
          </ul>
        </Card>
      )}
      {section.quiet === 0 ? null : (
        <p className="text-small text-tertiary">{t("quiet", { count: section.quiet })}</p>
      )}
    </section>
  )
}
