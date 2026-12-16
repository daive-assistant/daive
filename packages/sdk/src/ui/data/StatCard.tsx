import type { ReactNode } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Skeleton } from "../primitives/Skeleton.tsx"
import { TINT, TINT_RING } from "../primitives/tones.ts"
import type { LucideIcon, Tint } from "../types.ts"

export interface StatCardProps {
  readonly label: ReactNode
  readonly icon: LucideIcon
  /** The icon box's color: v0 gives each card its own (emerald, sky, indigo, amber). */
  readonly tint?: Tint | undefined
  /** The number, or `null` while it loads; `undefined` with `failed`. */
  readonly value?: ReactNode
  /** One line under the number: "2 of them ready to merge". */
  readonly hint?: ReactNode
  /** It could not be read: "—" and, in red, why (or "Could not read"). */
  readonly failed?: boolean | ReactNode
  /** The card opens the page that lists them. */
  readonly href?: string | undefined
  readonly className?: string | undefined
}

/**
 * A figure of the overview, v0's: its label and icon box, the number in 30 px, a line under it;
 * a link card that lifts on hover.
 */
export const StatCard = ({
  label,
  icon: Icon,
  tint = "violet",
  value,
  hint,
  failed = false,
  href,
  className,
}: StatCardProps) => {
  const t = useT(ComponentsMessages)
  const loading = value === null && failed === false
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-body font-medium text-secondary">{label}</span>
        <span
          className={cx(
            "flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset",
            TINT[tint],
            TINT_RING[tint],
          )}
        >
          <Icon aria-hidden className="size-4" />
        </span>
      </div>
      {loading ? (
        <div aria-hidden className="mt-3 flex flex-col gap-2">
          <Skeleton className="h-8 w-12 rounded-md" />
          <Skeleton className="h-3 w-28 opacity-60" />
        </div>
      ) : failed !== false ? (
        <>
          <p className="mt-3 text-[30px] leading-9 font-semibold text-disabled">—</p>
          <p className="mt-1 truncate text-small text-danger">
            {failed === true ? t("statFailed") : failed}
          </p>
        </>
      ) : (
        <>
          <p className="mt-3 text-[30px] leading-9 font-semibold tracking-tight text-primary tabular-nums">
            {value}
          </p>
          {hint === undefined ? null : (
            <p
              className="mt-1 truncate text-small text-secondary"
              title={typeof hint === "string" ? hint : undefined}
            >
              {hint}
            </p>
          )}
        </>
      )}
    </>
  )
  const frame = cx(
    "block min-w-0 rounded-xl border border-default bg-raised p-4 shadow-xs @min-[56rem]/stats:p-5",
    href !== undefined &&
      cx(
        "transition-[translate,border-color,box-shadow] duration-fast",
        "hover:-translate-y-0.5 hover:border-strong hover:shadow-sm motion-reduce:hover:translate-y-0",
        focusRing,
      ),
    className,
  )
  return href === undefined ? (
    <div aria-busy={loading || undefined} className={frame}>
      {body}
    </div>
  ) : (
    <a href={href} aria-busy={loading || undefined} className={frame}>
      {body}
    </a>
  )
}

/**
 * v0's row of figures, by the width it is given rather than the window's: one column, two from
 * 384 px, four in a row from 608 px (a 1024 px window beside the sidebar), so that what waits
 * stays above the fold. Its cards are tighter until there is room.
 */
export const StatGrid = ({
  children,
  className,
}: {
  readonly children: ReactNode
  readonly className?: string | undefined
}) => (
  <div className={cx("@container/stats", className)}>
    <div className="grid gap-3 @min-[24rem]/stats:grid-cols-2 @min-[38rem]/stats:grid-cols-4 @min-[56rem]/stats:gap-4">
      {children}
    </div>
  </div>
)
