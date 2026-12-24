import type { FieldType, RecordType } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  DateField,
  Field,
  FilterButton,
  FilterMenu,
  Input,
  Popover,
  SearchField,
} from "@daive/sdk/ui"
import { ArrowUpDown, ChevronDown, Funnel, TriangleAlert, X } from "lucide-react"
import { StoresMessages } from "../../messages.ts"
import type { Filter, ItemsPage } from "../../shared/query.ts"
import {
  fieldLabel,
  filterShapeOf,
  isSortable,
  SORT_CHANGED,
  SORT_CREATED,
  type Sort,
} from "../../shared/store.ts"
import { isNarrowed, type ListState, NOTHING_ASKED, withFilter } from "../model/listState.ts"

/** Between two values of a field: a number, or a day. */
const RangeFilter = ({
  field,
  label,
  type,
  value,
  onChange,
}: {
  readonly field: string
  readonly label: string
  readonly type: FieldType
  readonly value: Filter
  readonly onChange: (filter: Filter) => void
}) => {
  const t = useT(StoresMessages)
  const { date, number } = useFormatters()
  const days = type === "date" || type === "datetime"
  const said = (end: string) => (days ? date(Date.parse(`${end}T00:00:00`)) : number(Number(end)))
  const { from, to } = value
  const set = (end: "from" | "to", next: string | null) => {
    const { [end]: _gone, ...rest } = value
    onChange(next === null || next === "" ? rest : { ...rest, [end]: next })
  }
  const shown =
    from !== undefined && to !== undefined
      ? t("filter.between", { from: said(from), to: said(to) })
      : from !== undefined
        ? t("filter.from", { from: said(from) })
        : to !== undefined
          ? t("filter.to", { to: said(to) })
          : null
  return (
    <Popover
      align="start"
      aria-label={label}
      className="w-64 p-3"
      trigger={
        // Drawn as the menus of the filters beside it.
        <button
          type="button"
          className={`group inline-flex h-control-md max-w-72 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-body font-medium ring-1 ring-inset transition-colors duration-fast focus-visible:outline-2 focus-visible:outline-focus ${shown === null ? "text-secondary ring-field-line hover:bg-hover/60 hover:text-primary" : "bg-working-soft text-accent ring-working-line"}`}
        >
          <Funnel aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{shown === null ? label : `${label}: ${shown}`}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-60" />
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        {(["from", "to"] as const).map((end) => (
          <Field key={end} label={t(end === "from" ? "filter.least" : "filter.most")}>
            {(ids) =>
              days ? (
                <DateField
                  id={ids.id}
                  size="sm"
                  value={value[end] ?? null}
                  onChange={(next) => set(end, next)}
                />
              ) : (
                <Input
                  id={ids.id}
                  size="sm"
                  type="number"
                  value={value[end] ?? ""}
                  onChange={(event) => set(end, event.target.value)}
                />
              )
            }
          </Field>
        ))}
        {shown === null ? null : (
          <Button size="sm" variant="ghost" icon={X} onClick={() => onChange({ field })}>
            {t("filter.clearOne")}
          </Button>
        )}
      </div>
    </Popover>
  )
}

const sortKey = (sort: Sort): string => `${sort.descending === true ? "-" : ""}${sort.field}`

/** The search, the filters of the indexes, and the order of the list of a store. */
export const Filters = ({
  type,
  indexes,
  page,
  state,
  order,
  onChange,
}: {
  readonly type: RecordType
  readonly indexes: ReadonlyArray<string>
  /** What the server last gave: the values of each filter. */
  readonly page: ItemsPage | null
  readonly state: ListState
  /** The order now: mine, else the store's. */
  readonly order: Sort
  readonly onChange: (change: (now: ListState) => ListState) => void
}) => {
  const t = useT(StoresMessages)
  const filterOf = (field: string): Filter =>
    state.filters.find((one) => one.field === field) ?? { field }
  const unfit = page?.unfit ?? 0
  const sorts = [
    ...[SORT_CHANGED, SORT_CREATED].map((field) => ({
      field,
      descending: true as const,
      label: t(field === SORT_CHANGED ? "sort.changed" : "sort.created"),
    })),
    ...Object.entries(type.record)
      .filter(([, one]) => isSortable(one))
      .flatMap(([field]) => {
        const label = fieldLabel(type, field)
        return [
          { field, label: t("sort.up", { field: label }) },
          { field, descending: true as const, label: t("sort.down", { field: label }) },
        ]
      }),
  ]
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SearchField
        className="w-full @xl:w-64"
        pageSearch
        debounceMs={150}
        placeholder={t("list.search")}
        value={state.search}
        onChange={(search) => onChange((now) => ({ ...now, search, page: 1 }))}
      />
      {indexes.map((field) => {
        const held = type.record[field]
        if (held === undefined) return null
        const label = fieldLabel(type, field)
        const value = filterOf(field)
        return filterShapeOf(held) === "range" ? (
          <RangeFilter
            key={field}
            field={field}
            label={label}
            type={held}
            value={value}
            onChange={(next) => onChange((now) => withFilter(now, next))}
          />
        ) : (
          <FilterMenu
            key={field}
            icon={Funnel}
            label={label}
            searchFrom={8}
            options={optionsOf(page, field, held, value, {
              yes: t("value.yes"),
              no: t("value.no"),
            })}
            value={value.in ?? []}
            onChange={(next) => onChange((now) => withFilter(now, { field, in: next }))}
          />
        )
      })}
      {unfit === 0 && !state.unfit ? null : (
        <FilterButton
          danger
          icon={TriangleAlert}
          label={t("filter.unfit")}
          count={unfit}
          active={state.unfit}
          onClick={() => onChange((now) => ({ ...now, unfit: !now.unfit, page: 1 }))}
        />
      )}
      {isNarrowed(state) ? (
        <Button
          size="sm"
          variant="ghost"
          icon={X}
          onClick={() => onChange((now) => ({ ...NOTHING_ASKED, sort: now.sort }))}
        >
          {t("filter.clear")}
        </Button>
      ) : null}
      <span className="ml-auto">
        <FilterMenu
          mode="single"
          align="end"
          icon={ArrowUpDown}
          label={t("sort.label")}
          options={sorts.map((one) => ({ value: sortKey(one), label: one.label }))}
          value={[sortKey(order)]}
          onChange={([key]) => {
            const next = sorts.find((one) => sortKey(one) === key)
            if (next === undefined) return
            onChange((now) => ({
              ...now,
              page: 1,
              sort: {
                field: next.field,
                ...(next.descending === true ? { descending: true as const } : {}),
              },
            }))
          }}
        />
      </span>
    </div>
  )
}

/** What a filter offers: what the server counted, and the values checked it did not give. */
const optionsOf = (
  page: ItemsPage | null,
  field: string,
  type: FieldType,
  filter: Filter,
  words: { readonly yes: string; readonly no: string },
) => {
  const named = (key: string, label: string) =>
    type === "boolean" ? (key === "true" ? words.yes : words.no) : label
  const offered = page?.facets[field] ?? []
  const missing = (filter.in ?? []).filter((key) => offered.every((one) => one.key !== key))
  return [
    ...offered.map(({ key, label, count }) => ({ value: key, label: named(key, label), count })),
    ...missing.map((key) => ({ value: key, label: named(key, key), count: 0 })),
  ]
}
