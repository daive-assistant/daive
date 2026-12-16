import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"

export interface TableProps {
  /** The table's accessible name. */
  readonly label: string
  /** The column headers, in order. */
  readonly columns: ReadonlyArray<{ readonly key: string; readonly label: ReactNode }>
  /** Each row's cells, by column key; a missing cell is empty. */
  readonly rows: ReadonlyArray<Readonly<Record<string, ReactNode>>>
  readonly className?: string | undefined
}

/**
 * A small read-only table: a list of records (an output's list of objects), its headers above,
 * scrolling sideways in its container when it is wider. Not for long lists: no sorting, no paging.
 */
export const Table = ({ label, columns, rows, className }: TableProps) => (
  <div className={cx("min-w-0 overflow-x-auto rounded-md border border-subtle", className)}>
    <table aria-label={label} className="w-full border-collapse text-left text-body">
      <thead className="bg-sunken text-caption text-secondary">
        <tr>
          {columns.map((column) => (
            <th key={column.key} scope="col" className="px-3 py-1.5 font-medium whitespace-nowrap">
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-subtle">
        {rows.map((row, index) => (
          <tr key={index}>
            {columns.map((column) => (
              <td key={column.key} className="px-3 py-1.5 align-top text-primary">
                {row[column.key] ?? null}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
)
