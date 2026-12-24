import type { RecordType } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Field,
  IconButton,
  List,
  Menu,
  movedTo,
  Row,
  SegmentedControl,
  Select,
} from "@daive/sdk/ui"
import { LayoutGrid, Plus, Table2, X } from "lucide-react"
import { StoresMessages } from "../../../messages.ts"
import { listOf } from "../../../shared/layout.ts"
import {
  fieldLabel,
  isShort,
  isSortable,
  type ListLayout,
  SORT_CHANGED,
  SORT_CREATED,
  type Sort,
  type StoreDocument,
  titleFieldOf,
} from "../../../shared/store.ts"
import { IndexesField } from "./IndexesField.tsx"

const NEWEST: Sort = { field: SORT_CHANGED, descending: true }

/** How the list shows: table or cards, its columns in order, its order, its filters. */
export const ListEditor = ({
  type,
  document,
  onChange,
}: {
  readonly type: RecordType
  readonly document: StoreDocument
  readonly onChange: (document: StoreDocument) => void
}) => {
  const t = useT(StoresMessages)
  const layout = listOf(type, document)
  const title = titleFieldOf(type, document)
  const set = (change: Partial<ListLayout>) =>
    onChange({ ...document, list: { ...layout, ...change } })
  const rest = Object.entries(type.record)
    .filter(([name, held]) => name !== title && isShort(held) && !layout.columns.includes(name))
    .map(([name]) => name)
  const sort = layout.sort ?? NEWEST
  const sortable = Object.entries(type.record).filter(([, held]) => isSortable(held))
  return (
    <>
      <Field label={t("list.layout")}>
        {() => (
          <SegmentedControl
            aria-label={t("list.layout")}
            value={layout.layout}
            onChange={(next) => set({ layout: next })}
            options={[
              { value: "table", label: t("list.table"), icon: Table2 },
              { value: "cards", label: t("list.cards"), icon: LayoutGrid },
            ]}
          />
        )}
      </Field>
      <Field label={t("fields.titleField")} help={t("fields.titleFieldHelp")}>
        {(ids) => (
          <Select
            id={ids.id}
            aria-describedby={ids.describedBy}
            className="w-full"
            value={title}
            onChange={(titleField) => onChange({ ...document, titleField })}
            options={Object.entries(type.record)
              .filter(([, held]) => isSortable(held))
              .map(([name]) => ({ value: name, label: fieldLabel(type, name) }))}
          />
        )}
      </Field>
      <section aria-label={t("list.columns")} className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-label font-medium text-primary">{t("list.columns")}</h3>
          <Menu
            align="end"
            aria-label={t("list.addColumn")}
            trigger={
              <Button size="sm" icon={Plus} disabled={rest.length === 0}>
                {t("list.addColumn")}
              </Button>
            }
            items={rest.map((name) => ({
              key: name,
              label: fieldLabel(type, name),
              onSelect: () => set({ columns: [...layout.columns, name] }),
            }))}
          />
        </div>
        {layout.columns.length === 0 ? (
          <p className="text-small text-tertiary">{t("list.noColumn")}</p>
        ) : (
          <List
            aria-label={t("list.columns")}
            items={layout.columns}
            getKey={(name) => name}
            sortable={{
              nameOf: (name) => fieldLabel(type, name),
              onMove: async (moving, to) => {
                set({ columns: movedTo(layout.columns, moving, to.index) })
                return null
              },
            }}
            renderRow={(name, { sort: grip }) => (
              <Row
                leading={grip?.handle}
                title={fieldLabel(type, name)}
                controls={
                  <IconButton
                    size="sm"
                    icon={X}
                    label={t("list.removeColumn", { name: fieldLabel(type, name) })}
                    onClick={() => set({ columns: layout.columns.filter((one) => one !== name) })}
                  />
                }
              />
            )}
          />
        )}
      </section>
      <Field label={t("sort.default")}>
        {(ids) => (
          <span className="flex gap-2">
            <Select
              id={ids.id}
              className="min-w-0 flex-1"
              value={sort.field}
              onChange={(field) => set({ sort: { ...sort, field } })}
              options={[
                { value: SORT_CHANGED, label: t("sort.changed") },
                { value: SORT_CREATED, label: t("sort.created") },
                ...sortable.map(([name]) => ({ value: name, label: fieldLabel(type, name) })),
              ]}
            />
            <Select
              aria-label={t("sort.direction")}
              className="w-36"
              value={sort.descending === true ? "down" : "up"}
              onChange={(next) =>
                set({
                  sort: {
                    field: sort.field,
                    ...(next === "down" ? { descending: true as const } : {}),
                  },
                })
              }
              options={[
                { value: "up", label: t("sort.ascending") },
                { value: "down", label: t("sort.descending") },
              ]}
            />
          </span>
        )}
      </Field>
      <IndexesField
        type={type}
        value={document.indexes}
        onChange={(indexes) => onChange({ ...document, indexes })}
      />
    </>
  )
}
