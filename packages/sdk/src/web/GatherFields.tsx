import type { Gather } from "../contracts/index.ts"
import { useFormatters, useT } from "../i18n/react.tsx"
import { Field, Select } from "../ui/index.ts"
import { waitsOf, withQuiet } from "./gather.ts"
import { SdkWebMessages } from "./messages.ts"

/**
 * How long a rule waits before it starts once for a burst of events: the quiet it needs, and the
 * longest it waits, never under the quiet. The page around says what gathering is.
 */
export const GatherFields = ({
  value,
  onChange,
}: {
  readonly value: Gather
  readonly onChange: (next: Gather) => void
}) => {
  const t = useT(SdkWebMessages)
  const f = useFormatters()
  const optionsOf = (waits: ReadonlyArray<number>) =>
    waits.map((ms) => ({ value: String(ms), label: f.duration(ms) }))
  return (
    <div className="flex min-w-0 flex-wrap gap-4">
      <Field label={t("gather.quiet")}>
        {(ids) => (
          <Select<string>
            id={ids.id}
            aria-describedby={ids.describedBy}
            className="w-48"
            value={String(value.quietMs)}
            options={optionsOf(waitsOf(value.quietMs))}
            onChange={(ms) => onChange(withQuiet(value, Number(ms)))}
          />
        )}
      </Field>
      <Field label={t("gather.atMost")} help={t("gather.atMostHelp")}>
        {(ids) => (
          <Select<string>
            id={ids.id}
            aria-describedby={ids.describedBy}
            className="w-48"
            value={String(value.atMostMs)}
            options={optionsOf(waitsOf(value.atMostMs, value.quietMs))}
            onChange={(ms) => onChange({ ...value, atMostMs: Number(ms) })}
          />
        )}
      </Field>
    </div>
  )
}
