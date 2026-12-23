import type { Text } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Field, Input, Switch } from "@daive/sdk/ui"
import { GatherFields } from "@daive/sdk/web"
import { AutomationsWebMessages } from "../messages.ts"
import type { Editing } from "../model/editor.ts"

/**
 * "How often", on events: whether it starts once for a burst of them, once quiet or after the
 * longest wait, and its own cap of a day in place of the one of Settings › Automations.
 */
export const PaceSection = ({
  editing,
  setEditing,
  issues,
}: {
  readonly editing: Editing
  readonly setEditing: (next: Editing) => void
  /** The issues of its cap of a day. */
  readonly issues: ReadonlyArray<Text>
}) => {
  const t = useT(AutomationsWebMessages)
  const text = useText()
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Switch
        checked={editing.gathers}
        onChange={(gathers) => setEditing({ ...editing, gathers })}
        label={t("pace.gather")}
        description={t("pace.gatherHelp")}
      />
      {editing.gathers ? (
        <GatherFields
          value={editing.gather}
          onChange={(gather) => setEditing({ ...editing, gather })}
        />
      ) : null}
      <Field
        label={t("pace.perDay")}
        help={t("pace.perDayHelp")}
        error={issues.length === 0 ? undefined : issues.map((issue) => text(issue)).join(" ")}
      >
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            inputMode="numeric"
            value={editing.perDay}
            onChange={(event) => setEditing({ ...editing, perDay: event.target.value })}
            trailing={<span className="text-small text-tertiary">{t("pace.aDay")}</span>}
            className="w-36"
          />
        )}
      </Field>
    </div>
  )
}
