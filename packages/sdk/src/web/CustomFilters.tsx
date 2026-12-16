import { Check, ChevronDown, Pencil, Plus, SlidersHorizontal, X } from "lucide-react"
import { useState } from "react"
import type { FilterInfo } from "../contracts/index.ts"
import { useT, useText } from "../i18n/react.tsx"
import { Button, IconButton, Popover } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"

export interface CustomFiltersProps {
  /** The filters the person made on the kind, in their order. */
  readonly filters: ReadonlyArray<FilterInfo>
  /** The one applied to the view, `null` for none. */
  readonly value: string | null
  readonly onChange: (filter: string | null) => void
  /** "New filter": opens the plugin's editor. */
  readonly onAdd: () => void
  /** "Edit" beside each filter. */
  readonly onEdit?: ((filter: string) => void) | undefined
}

/** A line of the panel: what applies a filter, or none, the panel then closing. */
const LINE =
  "flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-body text-primary outline-hidden transition-colors duration-fast hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:outline-focus"

/**
 * "Advanced filters", among the list's controls: the filters the person made on the kind, one
 * applied to whichever view is shown (it narrows the rows, it is not a view). The trigger says the
 * one applied, a cross takes it off; its panel lists them to apply one, with "Edit" on each,
 * and "New filter". While there is none yet, the trigger opens the editor at once.
 */
export const CustomFilters = ({ filters, value, onChange, onAdd, onEdit }: CustomFiltersProps) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const [open, setOpen] = useState(false)
  const applied = filters.find((one) => one.id === value)
  const name = applied === undefined ? null : text(applied.label)
  const trigger = (
    <button
      type="button"
      aria-haspopup={filters.length === 0 ? "dialog" : "true"}
      onClick={filters.length === 0 ? onAdd : undefined}
      className={`group inline-flex h-control-md max-w-64 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-body font-medium whitespace-nowrap ring-1 ring-inset transition-colors duration-fast outline-hidden focus-visible:outline-2 focus-visible:outline-focus focus-visible:ring-transparent ${
        name === null
          ? "text-secondary ring-field-line hover:bg-hover/60 hover:text-primary"
          : "rounded-r-none bg-working-soft text-accent ring-working-line"
      }`}
    >
      <SlidersHorizontal aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">
        {name === null ? t("filters.advanced") : t("filters.applied", { filter: name })}
      </span>
      {filters.length === 0 ? null : (
        <ChevronDown
          aria-hidden
          className="size-3.5 shrink-0 opacity-60 transition-transform duration-fast group-data-[state=open]:rotate-180"
        />
      )}
    </button>
  )
  const close = (next: string | null) => {
    onChange(next)
    setOpen(false)
  }
  return (
    <span className="inline-flex shrink-0 items-stretch" data-testid="custom-filters">
      {filters.length === 0 ? (
        trigger
      ) : (
        <Popover
          open={open}
          onOpenChange={setOpen}
          align="start"
          aria-label={t("filters.advanced")}
          className="flex w-72 flex-col gap-0.5 p-1.5"
          trigger={trigger}
        >
          <p className="px-2 pt-1 pb-1.5 text-caption font-semibold tracking-wider text-tertiary uppercase">
            {t("filters.advanced")}
          </p>
          <div role="menu" aria-label={t("filters.advanced")} className="flex flex-col gap-0.5">
            <div className="flex items-center">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={applied === undefined}
                onClick={() => close(null)}
                className={LINE}
              >
                <span className="flex size-4 shrink-0 items-center justify-center">
                  {applied === undefined ? (
                    <Check aria-hidden className="size-3.5 text-accent" />
                  ) : null}
                </span>
                <span className="truncate text-secondary">{t("filters.none")}</span>
              </button>
            </div>
            {filters.map((filter) => {
              const on = filter.id === applied?.id
              const label = text(filter.label)
              return (
                <div key={filter.id} className="group/line flex items-center gap-0.5">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    onClick={() => close(filter.id)}
                    className={LINE}
                  >
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {on ? <Check aria-hidden className="size-3.5 text-accent" /> : null}
                    </span>
                    <span className="truncate">{label}</span>
                  </button>
                  {onEdit === undefined ? null : (
                    <IconButton
                      size="xs"
                      icon={Pencil}
                      label={t("filters.edit", { filter: label })}
                      onClick={() => {
                        setOpen(false)
                        onEdit(filter.id)
                      }}
                      className="text-tertiary hover:text-primary"
                    />
                  )}
                </div>
              )
            })}
          </div>
          <div className="mt-1 border-t border-subtle pt-1">
            <Button
              size="sm"
              variant="ghost"
              icon={Plus}
              onClick={() => {
                setOpen(false)
                onAdd()
              }}
              className="w-full justify-start px-2 text-secondary"
            >
              {t("filters.new")}
            </Button>
          </div>
          <p className="px-2 pt-1 pb-1 text-small text-tertiary">{t("filters.hint")}</p>
        </Popover>
      )}
      {name === null ? null : (
        // One with the trigger: the same chip, its right end takes the filter off.
        <button
          type="button"
          title={t("filters.clear", { filter: name })}
          onClick={() => onChange(null)}
          className="-ml-px inline-flex h-control-md w-7 shrink-0 items-center justify-center rounded-r-lg bg-working-soft text-accent ring-1 ring-working-line ring-inset transition-colors duration-fast outline-hidden hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
        >
          <X aria-hidden className="size-3.5" />
          <span className="sr-only">{t("filters.clear", { filter: name })}</span>
        </button>
      )}
    </span>
  )
}
