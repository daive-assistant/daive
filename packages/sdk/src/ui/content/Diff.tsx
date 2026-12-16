import { ChevronsUpDown, FileDiff } from "lucide-react"
import { Fragment, type ReactNode, useRef, useState } from "react"
import { MiddleTruncate } from "../data/MiddleTruncate.tsx"
import { cx, focusRingInset } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { useWidth } from "../internal/useWidth.ts"
import { ComponentsMessages } from "../messages.ts"
import {
  type DiffHunk,
  type DiffLine,
  type DiffSegment,
  diffStats,
  foldContext,
  splitRows,
} from "./diffHunks.ts"

export interface DiffProps {
  readonly hunks: ReadonlyArray<DiffHunk>
  /** The file, in a header with the counts of added and removed lines. */
  readonly path?: string | undefined
  /** Its language (highlighting is P1). */
  readonly language?: string | undefined
  /** `split` (side by side) only when the diff is at least 960 px wide; unified below. */
  readonly mode?: "unified" | "split" | undefined
  /** Line numbers in two gutters; without, a diff read back from a transcript (no numbers). */
  readonly numbered?: boolean | undefined
  /** Folds long runs of unchanged lines behind "12 unchanged lines" (default true). */
  readonly fold?: boolean | undefined
  /** Long lines wrap in the frame's width rather than scroll sideways (default false). */
  readonly wrap?: boolean | undefined
  /** What was cut, and a way out, at the end: "Diff cut: Daive shows 400 lines at most". */
  readonly truncated?: ReactNode
  /** In the header, on the right: a mode switch, a link. */
  readonly actions?: ReactNode
  readonly className?: string | undefined
}

const SPLIT_MIN = 960

const ROW_LOOK = {
  context: "",
  added: "bg-diff-add-bg text-diff-add-fg",
  removed: "bg-diff-del-bg text-diff-del-fg",
} as const

const GUTTER_LOOK = {
  context: "text-code-comment",
  added: "bg-diff-add-gutter text-diff-add-fg",
  removed: "bg-diff-del-gutter text-diff-del-fg",
} as const

const SIGN = { context: " ", added: "+", removed: "−" } as const

/**
 * A diff, unified with line numbers by default: `+` and `−` signs are kept, so that a
 * change is never told by color alone; long unchanged runs fold; side by side from 960 px.
 */
export const Diff = ({
  hunks,
  path,
  mode = "unified",
  numbered = true,
  fold = true,
  wrap = false,
  truncated,
  actions,
  className,
}: DiffProps) => {
  const t = useT(ComponentsMessages)
  const frame = useRef<HTMLDivElement | null>(null)
  const width = useWidth(frame)
  const split = mode === "split" && width !== null && width >= SPLIT_MIN
  const stats = diffStats(hunks)
  return (
    <figure
      ref={frame}
      className={cx(
        "min-w-0 overflow-hidden rounded-lg border border-default bg-raised",
        className,
      )}
    >
      {path === undefined && actions === undefined ? null : (
        <figcaption className="flex h-9 items-center gap-3 border-b border-subtle bg-sunken pr-1.5 pl-3">
          <FileDiff aria-hidden className="size-4 shrink-0 text-tertiary" />
          {path === undefined ? (
            <span className="flex-1" />
          ) : (
            <MiddleTruncate text={path} className="flex-1 font-mono text-mono-sm text-primary" />
          )}
          {hunks.length === 0 ? null : (
            <span className="flex shrink-0 items-center gap-1.5 font-mono text-mono-sm tabular-nums">
              <span aria-hidden className="text-success">
                +{stats.added}
              </span>
              <span aria-hidden className="text-danger">
                −{stats.removed}
              </span>
              <span className="sr-only">
                {t("diffStats", { added: stats.added, removed: stats.removed })}
              </span>
            </span>
          )}
          {actions === undefined ? null : (
            <span className="flex shrink-0 items-center gap-1">{actions}</span>
          )}
        </figcaption>
      )}
      {hunks.length === 0 ? (
        <p className="px-3 py-3 text-small text-secondary">{t("diffEmpty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table
            className={cx(
              "border-collapse font-mono text-mono",
              split || wrap ? "w-full table-fixed" : "w-max min-w-full",
            )}
          >
            <Columns split={split} numbered={numbered} />
            <tbody>
              {hunks.map((hunk, index) => (
                <Hunk
                  key={`${hunk.header}-${index}`}
                  hunk={hunk}
                  split={split}
                  numbered={numbered}
                  fold={fold}
                  wrap={wrap}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {truncated === undefined ? null : (
        <div className="border-t border-subtle bg-sunken px-3 py-2 text-small text-secondary">
          {truncated}
        </div>
      )}
    </figure>
  )
}

const Hunk = ({
  hunk,
  split,
  numbered,
  fold,
  wrap,
}: {
  readonly hunk: DiffHunk
  readonly split: boolean
  readonly numbered: boolean
  readonly fold: boolean
  readonly wrap: boolean
}) => {
  const segments: ReadonlyArray<DiffSegment> = fold
    ? foldContext(hunk.lines)
    : [{ type: "lines", lines: hunk.lines }]
  const span = split ? (numbered ? 6 : 4) : numbered ? 4 : 2
  return (
    <>
      <tr className="bg-diff-hunk-bg">
        <td
          colSpan={span}
          className="h-7 truncate px-3 font-mono text-mono-sm text-tertiary select-none"
        >
          {hunk.header}
        </td>
      </tr>
      {segments.map((segment, index) =>
        segment.type === "fold" ? (
          <Fold
            key={index}
            segment={segment}
            split={split}
            numbered={numbered}
            span={span}
            wrap={wrap}
          />
        ) : (
          <Lines key={index} lines={segment.lines} split={split} numbered={numbered} wrap={wrap} />
        ),
      )}
    </>
  )
}

const Fold = ({
  segment,
  split,
  numbered,
  span,
  wrap,
}: {
  readonly segment: DiffSegment
  readonly split: boolean
  readonly numbered: boolean
  readonly span: number
  readonly wrap: boolean
}) => {
  const t = useT(ComponentsMessages)
  const [open, setOpen] = useState(false)
  if (open) return <Lines lines={segment.lines} split={split} numbered={numbered} wrap={wrap} />
  return (
    <tr className="bg-diff-hunk-bg">
      <td colSpan={span} className="p-0">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cx(
            "flex h-7 w-full items-center gap-2 px-3 text-left font-sans text-caption text-secondary",
            "transition-colors duration-fast hover:bg-hover hover:text-primary",
            focusRingInset,
          )}
        >
          <ChevronsUpDown aria-hidden className="size-3.5 shrink-0" />
          {t("diffFolded", { n: segment.lines.length })}
        </button>
      </td>
    </tr>
  )
}

const Lines = ({
  lines,
  split,
  numbered,
  wrap,
}: {
  readonly lines: ReadonlyArray<DiffLine>
  readonly split: boolean
  readonly numbered: boolean
  readonly wrap: boolean
}) => {
  if (!split) {
    return lines.map((line, index) => (
      <tr key={index} className={ROW_LOOK[line.kind]}>
        {numbered ? (
          <>
            <LineNumber value={line.oldLine} kind={line.kind} />
            <LineNumber value={line.newLine} kind={line.kind} />
          </>
        ) : null}
        <Sign kind={line.kind} />
        <td className={wrap ? "pr-3 break-words whitespace-pre-wrap" : "pr-4 whitespace-pre"}>
          {line.text === "" ? "​" : line.text}
        </td>
      </tr>
    ))
  }
  return splitRows(lines).map((row, index) => (
    <tr key={index}>
      <Side line={row.left} numbered={numbered} which="old" />
      <Side line={row.right} numbered={numbered} which="new" />
    </tr>
  ))
}

const Side = ({
  line,
  numbered,
  which,
}: {
  readonly line: DiffLine | null
  readonly numbered: boolean
  readonly which: "old" | "new"
}) => {
  if (line === null) {
    return (
      <>
        {numbered ? <td className="w-12 bg-sunken" /> : null}
        <td className="w-5 bg-sunken" />
        <td className={cx("bg-sunken", which === "old" && "border-r border-subtle")} />
      </>
    )
  }
  return (
    <Fragment>
      {numbered ? (
        <LineNumber value={which === "old" ? line.oldLine : line.newLine} kind={line.kind} />
      ) : null}
      <Sign kind={line.kind} />
      <td
        className={cx(
          "pr-3 break-words whitespace-pre-wrap",
          ROW_LOOK[line.kind],
          which === "old" && "border-r border-subtle",
        )}
      >
        {line.text === "" ? "​" : line.text}
      </td>
    </Fragment>
  )
}

const LineNumber = ({
  value,
  kind,
}: {
  readonly value: number | null
  readonly kind: DiffLine["kind"]
}) => (
  <td
    className={cx(
      "w-12 min-w-12 px-2 text-right align-top text-mono-sm leading-5 tabular-nums select-none",
      GUTTER_LOOK[kind],
    )}
  >
    {value ?? ""}
  </td>
)

const Sign = ({ kind }: { readonly kind: DiffLine["kind"] }) => (
  <td className={cx("w-5 min-w-5 pl-1.5 align-top select-none", ROW_LOOK[kind])}>{SIGN[kind]}</td>
)

/** The widths of the columns: the first row is a hunk header spanning them all, so they are set here. */
const Columns = ({ split, numbered }: { readonly split: boolean; readonly numbered: boolean }) => {
  const side = (
    <>
      {numbered ? <col className="w-12" /> : null}
      <col className="w-5" />
      <col />
    </>
  )
  return (
    <colgroup>
      {split ? (
        <>
          {side}
          {side}
        </>
      ) : (
        side
      )}
    </colgroup>
  )
}
