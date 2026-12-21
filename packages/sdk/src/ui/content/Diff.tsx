import { ChevronsUpDown, FileDiff, Plus } from "lucide-react"
import {
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from "react"
import { MiddleTruncate } from "../data/MiddleTruncate.tsx"
import { cx, focusRingInset } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { useWidth } from "../internal/useWidth.ts"
import { ComponentsMessages } from "../messages.ts"
import {
  cutHunks,
  type DiffHunk,
  type DiffLine,
  type DiffSegment,
  type DiffSide,
  diffLineAt,
  diffLineCount,
  diffLineKey,
  diffStats,
  foldContext,
  splitRows,
} from "./diffHunks.ts"

/** Lines of one side of a diff, 1-based, inclusive: what a comment is about. */
export interface DiffRange {
  readonly side: DiffSide
  readonly start: number
  readonly end: number
}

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
  /**
   * Lines can be commented: a `+` in a gutter on hover and on the focused line, a click on it,
   * `Shift` to select up to 40 lines of a side (a click, or `↑`/`↓`), `c` on the focused line;
   * `s` there asks to suggest a change of them (`intent` "suggest"). Without it, nothing of this is
   * drawn.
   */
  readonly onComment?: ((range: DiffRange, intent?: "comment" | "suggest") => void) | undefined
  /**
   * What is drawn under a line, the whole width, by `${side}:${line}` (`new:12`, `old:10`): a note,
   * its box. A fold of unchanged lines that holds one opens.
   */
  readonly below?: ReadonlyMap<string, ReactNode> | undefined
  /** At most this many lines, up to the last line `below` draws under; "Show all" for the rest. */
  readonly maxLines?: number | undefined
}

const SPLIT_MIN = 960

/** How many lines one comment selects at most. */
export const DIFF_SELECT_AT_MOST = 40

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

/** A line of one side, as the diff's selection names it. */
interface At {
  readonly side: DiffSide
  readonly line: number
}

/** What the comments of a diff need while it is drawn: the focused line, the selection. */
interface Commenting {
  readonly focus: At | null
  /** The first line the table's roving focus starts on. */
  readonly first: At | null
  readonly selected: (at: At) => boolean
}

const sameAt = (a: At | null, b: At | null) =>
  a !== null && b !== null && a.side === b.side && a.line === b.line

/** The range from `anchor` to `focus` on one side, 40 lines at most from `focus`. */
const rangeOf = (anchor: At | null, focus: At): DiffRange => {
  if (anchor === null || anchor.side !== focus.side) {
    return { side: focus.side, start: focus.line, end: focus.line }
  }
  const from =
    Math.abs(anchor.line - focus.line) >= DIFF_SELECT_AT_MOST
      ? focus.line + Math.sign(anchor.line - focus.line) * (DIFF_SELECT_AT_MOST - 1)
      : anchor.line
  return { side: focus.side, start: Math.min(from, focus.line), end: Math.max(from, focus.line) }
}

/** The line a row, a cell or a `+` of the table stands for, from its `data-` attributes. */
const atOf = (
  element: Element | null,
  sideName = "data-side",
  lineName = "data-line",
): At | null => {
  const side = element?.getAttribute(sideName)
  const line = Number(element?.getAttribute(lineName))
  return (side === "old" || side === "new") && Number.isInteger(line) && line > 0
    ? { side, line }
    : null
}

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
  onComment,
  below,
  maxLines,
}: DiffProps) => {
  const t = useT(ComponentsMessages)
  const frame = useRef<HTMLDivElement | null>(null)
  const table = useRef<HTMLTableElement | null>(null)
  const width = useWidth(frame)
  const split = mode === "split" && width !== null && width >= SPLIT_MIN
  const stats = diffStats(hunks)
  const [all, setAll] = useState(false)
  const kept = useMemo(() => new Set(below?.keys() ?? []), [below])
  const shown = useMemo(
    () => (maxLines === undefined || all ? hunks : cutHunks(hunks, maxLines, kept)),
    [hunks, maxLines, all, kept],
  )
  const total = diffLineCount(hunks)
  const shownCount = diffLineCount(shown)
  const [focus, setFocus] = useState<At | null>(null)
  const [anchor, setAnchor] = useState<At | null>(null)
  const commenting = useMemo<Commenting | null>(() => {
    if (onComment === undefined) return null
    let first: At | null = null
    for (const hunk of shown) {
      for (const line of hunk.lines) {
        first ??= diffLineAt(line)
      }
    }
    const range = focus === null ? null : rangeOf(anchor, focus)
    return {
      focus,
      first,
      selected: (at) =>
        range !== null && at.side === range.side && at.line >= range.start && at.line <= range.end,
    }
  }, [onComment, shown, focus, anchor])

  const moveTo = (at: At, extend: boolean) => {
    if (!extend || anchor === null || anchor.side !== at.side) setAnchor(at)
    setFocus(at)
  }

  const onClick = (event: MouseEvent<HTMLTableElement>) => {
    if (onComment === undefined) return
    const target = event.target as Element
    const button = target.closest("[data-comment]")
    const at =
      button === null
        ? atOf(target.closest("[data-line]"))
        : atOf(button, "data-comment-side", "data-comment-line")
    if (at === null) return
    const extend = event.shiftKey && anchor !== null && anchor.side === at.side
    if (button === null) {
      moveTo(at, extend)
      return
    }
    // A `+` inside the lines selected comments them all; with `Shift`, up to it.
    const selection = focus === null ? null : rangeOf(anchor, focus)
    const inside =
      selection !== null &&
      selection.side === at.side &&
      at.line >= selection.start &&
      at.line <= selection.end
    if (extend) {
      setFocus(at)
      onComment(rangeOf(anchor, at))
    } else if (inside) onComment(selection)
    else {
      moveTo(at, false)
      onComment({ side: at.side, start: at.line, end: at.line })
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    if (onComment === undefined) return
    const target = event.target as Element
    if (target.getAttribute("data-line") === null) return
    const at = atOf(target)
    if (at === null) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const all = [...(table.current?.querySelectorAll("[data-line]") ?? [])].filter(
        (element) => !(split || event.shiftKey) || element.getAttribute("data-side") === at.side,
      )
      const index = all.indexOf(target)
      const next = all[index + (event.key === "ArrowDown" ? 1 : -1)]
      const nextAt = atOf(next ?? null)
      if (next === undefined || nextAt === null) return
      event.preventDefault()
      moveTo(nextAt, event.shiftKey)
      ;(next as HTMLElement).focus()
      return
    }
    if (
      (event.key === "c" || event.key === "s") &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      event.preventDefault()
      event.stopPropagation()
      onComment(
        rangeOf(sameAt(focus, at) ? anchor : null, at),
        event.key === "s" ? "suggest" : "comment",
      )
    }
  }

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
          {/* One listener for every line: its rows say which line they are. */}
          <table
            ref={table}
            onClick={commenting === null ? undefined : onClick}
            onKeyDown={commenting === null ? undefined : onKeyDown}
            className={cx(
              "border-collapse font-mono text-mono",
              split || wrap ? "w-full table-fixed" : "w-max min-w-full",
            )}
          >
            <Columns split={split} numbered={numbered} commenting={commenting !== null} />
            <tbody>
              {shown.map((hunk, index) => (
                <Hunk
                  key={`${hunk.header}-${index}`}
                  hunk={hunk}
                  split={split}
                  numbered={numbered}
                  fold={fold}
                  wrap={wrap}
                  commenting={commenting}
                  below={below}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shownCount < total ? (
        <div className="flex items-center gap-3 border-t border-subtle bg-sunken px-3 py-2 text-small text-secondary">
          <span className="flex-1">{t("diffLinesShown", { shown: shownCount, total })}</span>
          <button
            type="button"
            onClick={() => setAll(true)}
            className={cx("font-medium text-accent hover:underline", focusRingInset)}
          >
            {t("diffShowAll")}
          </button>
        </div>
      ) : null}
      {truncated === undefined ? null : (
        <div className="border-t border-subtle bg-sunken px-3 py-2 text-small text-secondary">
          {truncated}
        </div>
      )}
    </figure>
  )
}

/** How many columns a row spans. */
const spanOf = (split: boolean, numbered: boolean, commenting: boolean) =>
  (split ? (numbered ? 6 : 4) : numbered ? 4 : 2) + (commenting ? (split ? 2 : 1) : 0)

/** Whether a line of `lines` has something drawn under it. */
const holdsBelow = (
  lines: ReadonlyArray<DiffLine>,
  below: ReadonlyMap<string, ReactNode> | undefined,
) =>
  below !== undefined &&
  lines.some((line) => {
    const key = diffLineKey(line)
    return key !== null && below.has(key)
  })

const Hunk = ({
  hunk,
  split,
  numbered,
  fold,
  wrap,
  commenting,
  below,
}: {
  readonly hunk: DiffHunk
  readonly split: boolean
  readonly numbered: boolean
  readonly fold: boolean
  readonly wrap: boolean
  readonly commenting: Commenting | null
  readonly below: ReadonlyMap<string, ReactNode> | undefined
}) => {
  const segments: ReadonlyArray<DiffSegment> = fold
    ? foldContext(hunk.lines)
    : [{ type: "lines", lines: hunk.lines }]
  const span = spanOf(split, numbered, commenting !== null)
  const lines = (shown: ReadonlyArray<DiffLine>, key: number) => (
    <Lines
      key={key}
      lines={shown}
      split={split}
      numbered={numbered}
      wrap={wrap}
      span={span}
      commenting={commenting}
      below={below}
    />
  )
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
            span={span}
            forced={holdsBelow(segment.lines, below)}
            render={(shown) => lines(shown, index)}
          />
        ) : (
          lines(segment.lines, index)
        ),
      )}
    </>
  )
}

const Fold = ({
  segment,
  span,
  forced,
  render,
}: {
  readonly segment: DiffSegment
  readonly span: number
  /** A line of it has something drawn under it: it is open. */
  readonly forced: boolean
  readonly render: (lines: ReadonlyArray<DiffLine>) => ReactNode
}) => {
  const t = useT(ComponentsMessages)
  const [open, setOpen] = useState(false)
  if (open || forced) return render(segment.lines)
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

/** The `+` of a line one can comment: shown on hover of its row, and on the focused line. */
const CommentGutter = ({
  at,
  look,
  focused,
}: {
  readonly at: At | null
  readonly look: string
  readonly focused: boolean
}) => {
  const t = useT(ComponentsMessages)
  return (
    <td className={cx("w-6 min-w-6 p-0 align-top select-none", look)}>
      {at === null ? null : (
        <button
          type="button"
          data-comment
          data-comment-side={at.side}
          data-comment-line={at.line}
          tabIndex={-1}
          aria-label={t("diffComment", { line: at.line })}
          className={cx(
            "flex h-5 w-6 items-center justify-center rounded-sm text-accent hover:bg-hover",
            focused ? "opacity-100" : "opacity-0 group-hover:opacity-100",
          )}
        >
          <Plus aria-hidden className="size-3.5" />
        </button>
      )}
    </td>
  )
}

/** What a line row of a commented diff carries: who it is, whether it takes the focus. */
const lineProps = (at: At | null, commenting: Commenting | null) => {
  if (commenting === null || at === null) return {}
  const focused =
    sameAt(commenting.focus, at) || (commenting.focus === null && sameAt(commenting.first, at))
  return {
    "data-side": at.side,
    "data-line": at.line,
    tabIndex: focused ? 0 : -1,
    "aria-selected": commenting.selected(at),
  }
}

const SELECTED = "aria-selected:shadow-[inset_3px_0_0_var(--color-accent)]"

const Lines = ({
  lines,
  split,
  numbered,
  wrap,
  span,
  commenting,
  below,
}: {
  readonly lines: ReadonlyArray<DiffLine>
  readonly split: boolean
  readonly numbered: boolean
  readonly wrap: boolean
  readonly span: number
  readonly commenting: Commenting | null
  readonly below: ReadonlyMap<string, ReactNode> | undefined
}) => {
  /** What is drawn under the row of `keys`, each once. */
  const under = (keys: ReadonlyArray<string | null>, key: string) => {
    const nodes = [...new Set(keys)].flatMap((one) => {
      const node = one === null ? undefined : below?.get(one)
      return node === undefined ? [] : [<Fragment key={one}>{node}</Fragment>]
    })
    return nodes.length === 0 ? null : (
      <tr key={key}>
        <td colSpan={span} className="border-y border-subtle bg-sunken px-3 py-2 font-sans">
          {nodes}
        </td>
      </tr>
    )
  }
  if (!split) {
    return lines.map((line, index) => {
      const at = diffLineAt(line)
      const focused =
        commenting !== null &&
        (sameAt(commenting.focus, at) || commenting.selected(at ?? { side: "new", line: 0 }))
      return (
        <Fragment key={index}>
          <tr
            {...lineProps(at, commenting)}
            className={cx(
              ROW_LOOK[line.kind],
              commenting !== null && cx("group", SELECTED, focusRingInset),
            )}
          >
            {commenting === null ? null : (
              <CommentGutter at={at} look={GUTTER_LOOK[line.kind]} focused={focused} />
            )}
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
          {under([diffLineKey(line)], `below-${index}`)}
        </Fragment>
      )
    })
  }
  return splitRows(lines).map((row, index) => (
    <Fragment key={index}>
      <tr className={commenting === null ? undefined : "group"}>
        <Side line={row.left} numbered={numbered} which="old" commenting={commenting} />
        <Side line={row.right} numbered={numbered} which="new" commenting={commenting} />
      </tr>
      {under(
        [
          row.left === null ? null : diffLineKey(row.left),
          row.right === null ? null : diffLineKey(row.right),
        ],
        `below-${index}`,
      )}
    </Fragment>
  ))
}

const Side = ({
  line,
  numbered,
  which,
  commenting,
}: {
  readonly line: DiffLine | null
  readonly numbered: boolean
  readonly which: "old" | "new"
  readonly commenting: Commenting | null
}) => {
  if (line === null) {
    return (
      <>
        {commenting === null ? null : <td className="w-6 bg-sunken" />}
        {numbered ? <td className="w-12 bg-sunken" /> : null}
        <td className="w-5 bg-sunken" />
        <td className={cx("bg-sunken", which === "old" && "border-r border-subtle")} />
      </>
    )
  }
  // An unchanged line is commented on its new side only.
  const at = line.kind === "context" && which === "old" ? null : diffLineAt(line)
  const focused =
    commenting !== null && at !== null && (sameAt(commenting.focus, at) || commenting.selected(at))
  return (
    <Fragment>
      {commenting === null ? null : (
        <CommentGutter at={at} look={GUTTER_LOOK[line.kind]} focused={focused} />
      )}
      {numbered ? (
        <LineNumber value={which === "old" ? line.oldLine : line.newLine} kind={line.kind} />
      ) : null}
      <Sign kind={line.kind} />
      <td
        {...lineProps(at, commenting)}
        className={cx(
          "pr-3 break-words whitespace-pre-wrap",
          ROW_LOOK[line.kind],
          which === "old" && "border-r border-subtle",
          commenting !== null && at !== null && cx(SELECTED, focusRingInset),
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
const Columns = ({
  split,
  numbered,
  commenting,
}: {
  readonly split: boolean
  readonly numbered: boolean
  readonly commenting: boolean
}) => {
  const side = (
    <>
      {commenting ? <col className="w-6" /> : null}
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
