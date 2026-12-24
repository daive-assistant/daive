import type { RecordType } from "@daive/sdk/contracts"
import { Card } from "@daive/sdk/ui"
import type { Item } from "../../shared/items.ts"
import { fieldLabel, type Section } from "../../shared/store.ts"
import { isBlock, ValueWhole } from "./ValueView.tsx"

/** A section of the page of an item: its fields, each with its label. */
export const ItemSection = ({
  type,
  section,
  item,
}: {
  readonly type: RecordType
  readonly section: Section
  readonly item: Item
}) => (
  <Card padding="none">
    {section.title === undefined && section.description === undefined ? null : (
      <div className="border-b border-subtle px-5 py-3">
        {section.title === undefined ? null : (
          <h2 className="text-heading font-semibold text-primary">{section.title}</h2>
        )}
        {section.description === undefined ? null : (
          <p className="text-small text-secondary">{section.description}</p>
        )}
      </div>
    )}
    <dl
      className={`grid gap-x-6 gap-y-4 px-5 py-4 ${section.aside === true ? "" : "@md:grid-cols-2"}`}
    >
      {section.fields.map(({ field, width }) => {
        const held = type.record[field]
        if (held === undefined) return null
        const label = fieldLabel(type, field)
        // A long text alone under a title that already names it: its label would say it twice.
        const said = section.fields.length === 1 && section.title === label && isBlock(held)
        return (
          <div
            key={field}
            className={`flex min-w-0 flex-col gap-1 ${width === "half" || section.aside === true ? "" : "@md:col-span-2"}`}
          >
            <dt className={said ? "sr-only" : "text-small text-tertiary"}>{label}</dt>
            <dd className="min-w-0 text-body text-primary">
              <ValueWhole type={held} value={item.values[field]} />
            </dd>
          </div>
        )
      })}
    </dl>
  </Card>
)
