import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Badge, IconButton, useNow } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { Copy, History, TriangleAlert, Zap } from "lucide-react"
import { EventsWebMessages } from "../messages.ts"
import { givenRoute, mineRoute, newRoute } from "../model/addresses.ts"
import { dataOf, descriptionOf, type EventRow } from "../model/list.ts"
import { EventIcon, FieldsGlance, useRulesOn } from "./EventBits.tsx"

/** The words a row is named by. */
export const useRowLabel = (): ((row: EventRow) => string) => {
  const show = useText()
  return (row) =>
    row._tag === "Mine" ? row.entry.document?.label || row.entry.name : show(row.kind.label)
}

/** Where a row leads: my event's editor, or the page of one that is given. */
export const rowRoute = (row: EventRow): string =>
  row._tag === "Mine" ? mineRoute(row.entry.name) : givenRoute(row.key)

/** One event of the list: its name, its fields at a glance, what starts on it, when it last was. */
export const EventRowView = ({
  row,
  seen,
}: {
  readonly row: EventRow
  readonly seen: { readonly count: number; readonly lastAt: number } | undefined
}) => {
  const t = useT(EventsWebMessages)
  const f = useFormatters()
  const now = useNow()
  const label = useRowLabel()(row)
  const data = dataOf(row)
  const rules = useRulesOn(row.key).length
  const mine = row._tag === "Mine"
  const issues = mine ? row.entry.issues.length : 0
  const description = descriptionOf(row)
  return (
    <div className="group/event relative flex min-w-0 items-start gap-3 px-4 py-3.5">
      <EventIcon mine={mine} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <a
            href={hrefOf(rowRoute(row))}
            data-row-link=""
            tabIndex={-1}
            className="min-w-0 truncate font-medium text-primary outline-hidden after:absolute after:inset-0 after:content-['']"
          >
            {label}
          </a>
          <code className="min-w-0 truncate font-mono text-mono-sm text-tertiary">{row.key}</code>
          {mine && row.entry.document === null ? (
            <Badge tone="danger" icon={TriangleAlert}>
              {t("list.unreadable")}
            </Badge>
          ) : issues > 0 ? (
            <Badge tone="danger" icon={TriangleAlert}>
              {t("list.issues", { count: issues })}
            </Badge>
          ) : null}
        </div>
        {description.trim() === "" ? null : (
          <p className="line-clamp-2 text-small text-secondary">{description}</p>
        )}
        {data === null ? null : <FieldsGlance data={data} />}
        {rules === 0 && seen === undefined && !mine ? null : (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-tertiary">
            {rules === 0 && !mine ? null : (
              <span className="inline-flex items-center gap-1">
                <Zap aria-hidden className="size-3" />
                {rules === 0 ? t("list.unused") : t("list.uses", { count: rules })}
              </span>
            )}
            {seen === undefined && !mine ? null : (
              <span className="inline-flex items-center gap-1">
                <History aria-hidden className="size-3" />
                {seen === undefined
                  ? t("list.never")
                  : t("list.seen", {
                      count: seen.count,
                      when: f.relativeTime(seen.lastAt, Math.max(now, seen.lastAt)),
                    })}
              </span>
            )}
          </span>
        )}
      </div>
      {data === null ? null : (
        <span className="relative z-1 shrink-0 opacity-0 transition-opacity duration-fast group-focus-within/event:opacity-100 group-hover/event:opacity-100 [@media(hover:none)]:opacity-100">
          <IconButton
            icon={Copy}
            size="sm"
            label={t("list.duplicateOf", { label })}
            href={hrefOf(newRoute({ from: row.key }))}
          />
        </span>
      )}
    </div>
  )
}
