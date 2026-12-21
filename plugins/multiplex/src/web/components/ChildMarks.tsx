import type { WorkNode } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { hrefOf, markWordOf, StateMark } from "@daive/sdk/web"
import { MultiplexMessages } from "../../messages.ts"
import { doneOf, isSessionNode } from "../model/roots.ts"

/** The most marks a tile shows; the others are told as `+12`. */
const MARKS_AT_MOST = 8

const MARK =
  "inline-flex size-5 items-center justify-center rounded hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"

/**
 * One mark per direct child of a tile, in the order they started: its state's icon, still (the
 * wall turns nothing), eight at most then `+12`, and `2 of 4 done` at the right. Open, each mark
 * is a way in: a child session shows its conversation in the tile (`onSession`), a subagent, a
 * step or a run opens its page.
 */
export const ChildMarks = ({
  nodes,
  open,
  onSession,
}: {
  readonly nodes: ReadonlyArray<WorkNode>
  /** The tile is open: the marks are buttons. */
  readonly open: boolean
  /** A child session's mark was pressed: its conversation shows in the tile. */
  readonly onSession: (session: string) => void
}) => {
  const t = useT(MultiplexMessages)
  const text = useText()
  const f = useFormatters()
  if (nodes.length === 0) return null
  const shown = nodes.slice(0, MARKS_AT_MOST)
  const more = nodes.length - shown.length
  return (
    <div className="flex h-6 shrink-0 items-center gap-0.5" data-marks={nodes.length}>
      {shown.map((child) => {
        const word = markWordOf({ state: child.state })
        const name = `${text(child.title)}, ${text(word)}`
        const mark = <StateMark state={child.state} word={word} iconOnly still size="sm" />
        if (!open) return <span key={child.id}>{mark}</span>
        if (isSessionNode(child)) {
          return (
            <button
              key={child.id}
              type="button"
              aria-label={name}
              className={MARK}
              onClick={() => onSession(child.id.slice("session:".length))}
            >
              {mark}
            </button>
          )
        }
        return child.href === null ? (
          <span key={child.id}>{mark}</span>
        ) : (
          <a key={child.id} href={hrefOf(child.href)} aria-label={name} className={MARK}>
            {mark}
          </a>
        )
      })}
      {more > 0 ? (
        <span className="pl-1 text-caption text-tertiary tabular-nums">{`+${f.number(more)}`}</span>
      ) : null}
      <span className="min-w-0 flex-1" />
      <span className="shrink-0 text-caption text-tertiary tabular-nums">
        {t("doneOf", doneOf(nodes))}
      </span>
    </div>
  )
}
