import { CircleCheck, CircleX, TriangleExclamationPoint } from "lucide-react"
import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { type TextOrNode, useWords } from "../internal/text.tsx"
import { ComponentsMessages } from "../messages.ts"
import type { LucideIcon } from "../types.ts"

/** How a value stands, said by an icon and a word, never by color alone. */
export type FactTone = "ok" | "warn" | "danger" | "neutral"

export interface DataListItem {
  /** The label: "Account", "failed_jobs". A `Text` is rendered in the reader's language. */
  readonly key: TextOrNode
  readonly value: TextOrNode
  /** Where the value comes from, at the end of the line: a chip "from team/api!42". */
  readonly source?: ReactNode
  /** Mono value: an id, a path, a branch. */
  readonly mono?: boolean | undefined
  /** An icon before the value, for a value that is fine, to check, or wrong. */
  readonly tone?: FactTone | undefined
  /** A stable React key, when labels repeat. */
  readonly id?: string | undefined
}

export interface DataListProps {
  readonly items: ReadonlyArray<DataListItem>
  /** `columns`: labels in a 160 px column from 480 px of container; `stacked`: label above. */
  readonly layout?: "columns" | "stacked" | undefined
  /** A line between rows. */
  readonly divided?: boolean | undefined
  readonly className?: string | undefined
}

const TONE_ICONS: Readonly<Record<Exclude<FactTone, "neutral">, readonly [LucideIcon, string]>> = {
  ok: [CircleCheck, "text-success-dot"],
  warn: [TriangleExclamationPoint, "text-waiting-dot"],
  danger: [CircleX, "text-danger-dot"],
}

/**
 * Dense rows of a label and its value (a key-value list): the facts of a connection test, a run's
 * inputs with their source. A `<dl>`.
 */
export const DataList = ({
  items,
  layout = "columns",
  divided = false,
  className,
}: DataListProps) => {
  const t = useT(ComponentsMessages)
  const words = useWords()
  const columns = layout === "columns"
  return (
    <div className={cx("@container min-w-0", className)}>
      <dl
        className={cx(
          "grid min-w-0 text-body",
          columns && "@[480px]:grid-cols-[160px_minmax(0,1fr)]",
          divided && "divide-y divide-subtle",
        )}
      >
        {items.map((item, index) => {
          const toned =
            item.tone === undefined || item.tone === "neutral" ? null : TONE_ICONS[item.tone]
          const Icon = toned?.[0]
          return (
            <div
              key={item.id ?? index}
              className={cx(
                "grid min-w-0 gap-x-4 gap-y-0.5 py-1.5",
                columns && "@[480px]:col-span-2 @[480px]:grid-cols-subgrid @[480px]:items-baseline",
              )}
            >
              <dt className="min-w-0 truncate text-small text-secondary @[480px]:text-body">
                {words(item.key)}
              </dt>
              <dd className="flex min-w-0 items-start gap-2">
                {Icon === undefined ? null : (
                  <>
                    <Icon aria-hidden className={cx("mt-0.5 size-4 shrink-0", toned?.[1])} />
                    <span className="sr-only">
                      {t(
                        item.tone === "ok"
                          ? "factOk"
                          : item.tone === "warn"
                            ? "factWarn"
                            : "factDanger",
                      )}
                      ,{" "}
                    </span>
                  </>
                )}
                <span
                  className={cx(
                    "min-w-0 flex-1 break-words text-primary",
                    item.mono && "font-mono text-mono",
                  )}
                >
                  {words(item.value)}
                </span>
                {item.source === undefined ? null : <span className="shrink-0">{item.source}</span>}
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}

/** The same component, under the name of a key-value list. */
export const KeyValue = DataList
export type KeyValueProps = DataListProps
