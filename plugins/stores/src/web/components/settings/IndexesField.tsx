import type { RecordType } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Checkbox } from "@daive/sdk/ui"
import { StoresMessages } from "../../../messages.ts"
import { fieldLabel, filterShapeOf } from "../../../shared/store.ts"

/** The fields I filter by: a box each, those that cannot be one left out. */
export const IndexesField = ({
  type,
  value,
  onChange,
}: {
  readonly type: RecordType
  readonly value: ReadonlyArray<string>
  readonly onChange: (indexes: ReadonlyArray<string>) => void
}) => {
  const t = useT(StoresMessages)
  const names = Object.entries(type.record)
    .filter(([, held]) => filterShapeOf(held) !== null)
    .map(([name]) => name)
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-label font-medium text-primary">{t("fields.indexes")}</legend>
      <p className="text-small text-secondary">{t("fields.indexesHelp")}</p>
      <div className="grid gap-2 pt-1 @sm:grid-cols-2">
        {names.map((name) => (
          <Checkbox
            key={name}
            label={fieldLabel(type, name)}
            checked={value.includes(name)}
            // Kept in the order of the schema: the filters read like the items do.
            onChange={(on) =>
              onChange(names.filter((one) => (one === name ? on : value.includes(one))))
            }
          />
        ))}
      </div>
    </fieldset>
  )
}
