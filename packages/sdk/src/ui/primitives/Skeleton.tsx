import { cx } from "../internal/cx.ts"

export interface SkeletonProps {
  /** Its size and shape, as utilities (`h-4 w-40`, `size-8 rounded-full`). */
  readonly className?: string | undefined
}

/**
 * A block where content will be, v0's: the line color (zinc-200, zinc-800 in dark), a slow
 * pulse. Hidden from screen readers; the region around it says `aria-busy` (`AsyncContent` does).
 */
export const Skeleton = ({ className = "" }: SkeletonProps) => (
  <span
    aria-hidden
    className={cx(
      "block animate-pulse bg-default",
      // Defaults only where `className` says nothing: utilities of one property do not override.
      !/(^|\s)(h|size)-/.test(className) && "h-4",
      !/(^|\s)rounded/.test(className) && "rounded-sm",
      className,
    )}
  />
)

/** A row of a list while it loads: 52 px, an icon, a title and a meta line. */
export const SkeletonRow = ({ meta = true }: { readonly meta?: boolean | undefined }) => (
  <div aria-hidden className="flex h-row-double items-center gap-3 px-3">
    <Skeleton className="size-5 rounded-md" />
    <div className="flex flex-1 flex-col gap-1.5">
      <Skeleton className="h-3.5 w-2/5" />
      {meta ? <Skeleton className="h-3 w-1/4" /> : null}
    </div>
    <Skeleton className="h-5 w-16 rounded-full" />
  </div>
)

const WIDTHS = ["w-full", "w-11/12", "w-4/5", "w-full", "w-3/5"] as const

/** Lines of text while they load; the last one shorter. */
export const SkeletonText = ({ lines = 3 }: { readonly lines?: number | undefined }) => (
  <div aria-hidden className="flex flex-col gap-2">
    {Array.from({ length: lines }, (_, index) => (
      <Skeleton
        key={index}
        className={cx("h-3.5", index === lines - 1 && lines > 1 ? "w-3/5" : WIDTHS[index % 5])}
      />
    ))}
  </div>
)

/** A page header while it loads: a title and a description line. */
export const SkeletonHeader = () => (
  <div aria-hidden className="flex flex-col gap-3 py-1">
    <Skeleton className="h-7 w-64 rounded-md" />
    <Skeleton className="h-3.5 w-96 max-w-full" />
  </div>
)

const LIST_WIDTHS = ["w-3/5", "w-4/5", "w-2/5", "w-3/4", "w-1/2"] as const

/**
 * A list while it loads, v0's: its card with `rows` rows, each a round mark, a title line of its
 * own width and a short meta line.
 */
export const ListSkeleton = ({ rows = 5 }: { readonly rows?: number | undefined }) => (
  <div
    aria-hidden
    className="flex flex-col divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised shadow-xs"
  >
    {Array.from({ length: rows }, (_, index) => (
      <div key={index} className="flex items-center gap-3 px-4 py-3.5">
        <Skeleton className="size-4 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className={cx("h-3", LIST_WIDTHS[index % LIST_WIDTHS.length])} />
          <Skeleton className="h-2.5 w-24 opacity-60" />
        </div>
      </div>
    ))}
  </div>
)
