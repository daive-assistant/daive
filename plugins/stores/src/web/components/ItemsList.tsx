import type { RecordType } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Card, Checkbox, IconButton, Menu, type Selection } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { ArrowDown, ArrowUp, EllipsisVertical, Eye, Pencil, Trash2 } from "lucide-react"
import type { ReactNode } from "react"
import { StoresMessages } from "../../messages.ts"
import { type Item, itemTitle } from "../../shared/items.ts"
import { fieldLabel, isSortable, type Sort } from "../../shared/store.ts"
import { editRoute, itemRoute } from "../routes.ts"
import { ValueLine } from "./ValueView.tsx"

export interface ItemsListProps {
  readonly store: string
  /** The schema with the paths shown (`widened`), as the items hold their values. */
  readonly type: RecordType
  readonly titleField: string
  readonly columns: ReadonlyArray<string>
  readonly items: ReadonlyArray<Item>
  readonly label: string
  readonly sort?: Sort | null
  readonly onSort?: (field: string) => void
  /** The fields `onSort` can sort by; unsaid: each that has an order. */
  readonly sortable?: (field: string) => boolean
  readonly selection?: Selection
  readonly onDelete?: (item: Item, title: string) => void
}

/** The link of an item, stretched over its row or its card. */
const TitleLink = ({ href, children }: { readonly href: string; readonly children: ReactNode }) => (
  <a
    href={href}
    className="block truncate font-medium text-primary after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus"
  >
    {children}
  </a>
)

const ItemMenu = ({
  store,
  item,
  title,
  onDelete,
}: {
  readonly store: string
  readonly item: Item
  readonly title: string
  readonly onDelete: NonNullable<ItemsListProps["onDelete"]>
}) => {
  const t = useT(StoresMessages)
  const label = t("list.actions", { name: title })
  return (
    <span className="relative z-10">
      <Menu
        aria-label={label}
        align="end"
        trigger={<IconButton size="sm" icon={EllipsisVertical} label={label} />}
        items={[
          {
            key: "open",
            label: t("item.open"),
            icon: Eye,
            href: hrefOf(itemRoute(store, item.id)),
          },
          {
            key: "edit",
            label: t("item.edit"),
            icon: Pencil,
            href: hrefOf(editRoute(store, item.id)),
          },
          { type: "separator", key: "last" },
          {
            key: "delete",
            label: t("delete.confirm"),
            icon: Trash2,
            tone: "danger",
            onSelect: () => onDelete(item, title),
          },
        ]}
      />
    </span>
  )
}

const HeadCell = ({
  label,
  field,
  sort,
  onSort,
}: {
  readonly label: string
  readonly field: string
  readonly sort: Sort | null
  readonly onSort: ((field: string) => void) | undefined
}) => {
  const on = sort?.field === field
  const down = on && sort.descending === true
  const Arrow = down ? ArrowDown : ArrowUp
  return (
    <th
      scope="col"
      aria-sort={on ? (down ? "descending" : "ascending") : undefined}
      className="px-3 py-2 text-left font-medium whitespace-nowrap"
    >
      {onSort === undefined ? (
        label
      ) : (
        <button
          type="button"
          onClick={() => onSort(field)}
          className="group/sort -mx-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
        >
          {label}
          <Arrow
            aria-hidden
            className={`size-3 ${on ? "text-accent" : "opacity-0 group-hover/sort:opacity-60"}`}
          />
        </button>
      )}
    </th>
  )
}

/** The items as a table: the title, then the columns I chose; a header sorts. */
export const ItemsTable = ({
  store,
  type,
  titleField,
  columns,
  items,
  label,
  sort = null,
  onSort,
  sortable = () => true,
  selection,
  onDelete,
}: ItemsListProps) => {
  const t = useT(StoresMessages)
  const held = (field: string) => type.record[field]
  const sortOf = (field: string) => {
    const one = held(field)
    return one !== undefined && isSortable(one) && sortable(field) ? onSort : undefined
  }
  const chosen = items.filter((one) => selection?.selected.has(one.id)).length
  const toggle = (id: string, on: boolean) => {
    if (selection === undefined) return
    const next = new Set(selection.selected)
    if (on) next.add(id)
    else next.delete(id)
    selection.onChange(next)
  }
  return (
    <div className="relative overflow-x-auto rounded-xl border border-default bg-raised shadow-xs">
      <table aria-label={label} className="w-full border-collapse text-body">
        <thead className="border-b border-default text-small text-secondary">
          <tr>
            {selection === undefined ? null : (
              <th scope="col" className="w-10 py-2 pl-4 text-left">
                <Checkbox
                  aria-label={t("list.selectAll")}
                  checked={chosen === 0 ? false : chosen === items.length ? true : "indeterminate"}
                  onChange={(on) =>
                    selection.onChange(new Set(on ? items.map((one) => one.id) : []))
                  }
                />
              </th>
            )}
            {[titleField, ...columns].map((field) => (
              <HeadCell
                key={field}
                field={field}
                label={fieldLabel(type, field)}
                sort={sort}
                onSort={sortOf(field)}
              />
            ))}
            {onDelete === undefined ? null : (
              <th scope="col" className="w-12">
                <span className="sr-only">{t("list.actionsColumn")}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle">
          {items.map((item) => {
            const title = itemTitle(item, type, titleField)
            const selected = selection?.selected.has(item.id) === true
            return (
              <tr
                key={item.id}
                className={`relative h-11 transition-colors duration-fast ${selected ? "bg-working-soft" : "hover:bg-hover"}`}
              >
                {selection === undefined ? null : (
                  <td className="py-2 pl-4">
                    <span className="relative z-10 flex">
                      <Checkbox
                        aria-label={t("list.select", { name: title })}
                        checked={selected}
                        onChange={(on) => toggle(item.id, on)}
                      />
                    </span>
                  </td>
                )}
                <td className="max-w-80 min-w-40 px-3 py-2">
                  <TitleLink href={hrefOf(itemRoute(store, item.id))}>{title}</TitleLink>
                </td>
                {columns.map((field) => {
                  const one = held(field)
                  return (
                    <td key={field} className="max-w-64 px-3 py-2 text-secondary">
                      {one === undefined ? null : (
                        <span className="flex min-w-0">
                          <ValueLine type={one} value={item.values[field]} />
                        </span>
                      )}
                    </td>
                  )
                })}
                {onDelete === undefined ? null : (
                  <td className="pr-2 text-right">
                    <ItemMenu store={store} item={item} title={title} onDelete={onDelete} />
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The items as cards: the title, then each field I chose that holds something. */
export const ItemsCards = ({
  store,
  type,
  titleField,
  columns,
  items,
  label,
  selection,
  onDelete,
}: ItemsListProps) => {
  const t = useT(StoresMessages)
  return (
    <ul aria-label={label} className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-3">
      {items.map((item) => {
        const title = itemTitle(item, type, titleField)
        const shown = columns.filter((field) => item.values[field] !== undefined)
        const selected = selection?.selected.has(item.id) === true
        return (
          <li key={item.id} className="min-w-0">
            <Card interactive padding="none" className="h-full">
              <div className="flex flex-col gap-3 p-4">
                <div className="flex items-start gap-2">
                  {selection === undefined ? null : (
                    <span className="relative z-10 flex pt-0.5">
                      <Checkbox
                        aria-label={t("list.select", { name: title })}
                        checked={selected}
                        onChange={(on) => {
                          const next = new Set(selection.selected)
                          if (on) next.add(item.id)
                          else next.delete(item.id)
                          selection.onChange(next)
                        }}
                      />
                    </span>
                  )}
                  <h3 className="min-w-0 flex-1 text-body" title={title}>
                    <TitleLink href={hrefOf(itemRoute(store, item.id))}>{title}</TitleLink>
                  </h3>
                  {onDelete === undefined ? null : (
                    <span className="-mt-1 -mr-1.5">
                      <ItemMenu store={store} item={item} title={title} onDelete={onDelete} />
                    </span>
                  )}
                </div>
                {shown.length === 0 ? null : (
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-small">
                    {shown.map((field) => {
                      const one = type.record[field]
                      return one === undefined ? null : (
                        <div key={field} className="col-span-2 grid grid-cols-subgrid items-center">
                          <dt className="text-tertiary">{fieldLabel(type, field)}</dt>
                          <dd className="flex min-w-0 text-secondary">
                            <ValueLine type={one} value={item.values[field]} wrap />
                          </dd>
                        </div>
                      )
                    })}
                  </dl>
                )}
              </div>
            </Card>
          </li>
        )
      })}
    </ul>
  )
}
