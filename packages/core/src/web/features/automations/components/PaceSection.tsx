import type { Text } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Field, Input, Select, Switch } from "@daive/sdk/ui"
import { AutomationsWebMessages } from "../messages.ts"
import { type Editing, waitsOf, withQuiet } from "../model/editor.ts"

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
  const f = useFormatters()
  const text = useText()
  const { gather } = editing
  const optionsOf = (waits: ReadonlyArray<number>) =>
    waits.map((ms) => ({ value: String(ms), label: f.duration(ms) }))
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Switch
        checked={editing.gathers}
        onChange={(gathers) => setEditing({ ...editing, gathers })}
        label={t("pace.gather")}
        description={t("pace.gatherHelp")}
      />
      {editing.gathers ? (
        <div className="flex min-w-0 flex-wrap gap-4">
          <Field label={t("pace.quiet")}>
            {(ids) => (
              <Select<string>
                id={ids.id}
                aria-describedby={ids.describedBy}
                className="w-48"
                value={String(gather.quietMs)}
                options={optionsOf(waitsOf(gather.quietMs))}
                onChange={(ms) => setEditing({ ...editing, gather: withQuiet(gather, Number(ms)) })}
              />
            )}
          </Field>
          <Field label={t("pace.atMost")} help={t("pace.atMostHelp")}>
            {(ids) => (
              <Select<string>
                id={ids.id}
                aria-describedby={ids.describedBy}
                className="w-48"
                value={String(gather.atMostMs)}
                options={optionsOf(waitsOf(gather.atMostMs, gather.quietMs))}
                onChange={(ms) =>
                  setEditing({ ...editing, gather: { ...gather, atMostMs: Number(ms) } })
                }
              />
            )}
          </Field>
        </div>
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
