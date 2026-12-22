import { useT, useText } from "@daive/sdk/i18n/react"
import { Badge, IconButton } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { Copy, Link2, RefreshCw, TriangleAlert } from "lucide-react"
import { SchemasWebMessages } from "../messages.ts"
import { mineRoute, newRoute, providedRoute } from "../model/addresses.ts"
import { holdersOf, type SchemaRow, typeOf } from "../model/list.ts"
import { SchemaIcon, TypeGlance, useUses } from "./SchemaBits.tsx"

/** The words a row is named by. */
export const useRowLabel = (): ((row: SchemaRow) => string) => {
  const t = useT(SchemasWebMessages)
  const show = useText()
  return (row) => {
    if (row._tag === "Mine") return row.entry.document?.label || row.entry.name
    const { of, label } = row.schema
    return of === null ? show(label) : t("list.of", { of: show(of), label: show(label) })
  }
}

/** Where a row leads: my schema's editor, or the page of one that is given. */
export const rowRoute = (row: SchemaRow): string =>
  row._tag === "Mine" ? mineRoute(row.entry.name) : providedRoute(row.schema.name)

/** One schema of the list: its name, what it holds at a glance, and whether it is used. */
export const SchemaRowView = ({ row }: { readonly row: SchemaRow }) => {
  const t = useT(SchemasWebMessages)
  const label = useRowLabel()(row)
  const type = typeOf(row)
  const holders = holdersOf(useUses(row.key))
  const behind = holders.filter((one) => one.state === "behind").length
  const mine = row._tag === "Mine"
  const issues = mine ? row.entry.issues.length : 0
  const description = mine ? row.entry.document?.description : row.schema.description
  return (
    <div className="group/schema relative flex min-w-0 items-start gap-3 px-4 py-3.5">
      <SchemaIcon type={type} mine={mine} />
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
          <code className="min-w-0 truncate font-mono text-mono-sm text-tertiary">
            {mine ? row.entry.name : row.schema.name}
          </code>
          {type === null && mine ? (
            <Badge tone="danger" icon={TriangleAlert}>
              {t("list.unreadable")}
            </Badge>
          ) : issues > 0 ? (
            <Badge tone="danger" icon={TriangleAlert}>
              {t("list.issues", { count: issues })}
            </Badge>
          ) : null}
          {behind === 0 ? null : (
            <Badge tone="waiting" icon={RefreshCw}>
              {t("list.behind", { count: behind })}
            </Badge>
          )}
        </div>
        {description === undefined || description.trim() === "" ? null : (
          <p className="line-clamp-2 text-small text-secondary">{description}</p>
        )}
        {type === null ? null : <TypeGlance type={type} />}
        {holders.length === 0 && !mine ? null : (
          <span className="inline-flex items-center gap-1 text-caption text-tertiary">
            <Link2 aria-hidden className="size-3" />
            {holders.length === 0 ? t("list.unused") : t("list.uses", { count: holders.length })}
          </span>
        )}
      </div>
      {type === null ? null : (
        <span className="relative z-1 shrink-0 opacity-0 transition-opacity duration-fast group-focus-within/schema:opacity-100 group-hover/schema:opacity-100 [@media(hover:none)]:opacity-100">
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
