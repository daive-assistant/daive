import { type ReactNode, useEffect, useRef } from "react"
import { cx } from "../internal/cx.ts"

export interface LogViewProps {
  /** What the process wrote so far. */
  readonly text: string
  /** Shown inside, dimmed, while the text is empty ("Nothing shown for now."). */
  readonly empty: ReactNode
  /** Under the text, dimmed: why it stops here (a cap, a cut). */
  readonly note?: ReactNode
  readonly "aria-label"?: string | undefined
  readonly className?: string | undefined
}

/** Within this many pixels of the end, the log still follows what arrives. */
const FOLLOW_SLACK = 24

/**
 * A process's output, v0's terminal: dark in both themes, mono 12 / 20, 96 px at least and 45 % of
 * the window at most; it follows its end as lines arrive, unless I scrolled up to read.
 */
export const LogView = ({ text, empty, note, className, ...aria }: LogViewProps) => {
  const box = useRef<HTMLPreElement | null>(null)
  const following = useRef(true)
  useEffect(() => {
    const node = box.current
    if (node !== null && following.current) node.scrollTop = node.scrollHeight
  }, [text])
  return (
    <pre
      ref={box}
      role="log"
      aria-label={aria["aria-label"]}
      onScroll={(event) => {
        const node = event.currentTarget
        following.current = node.scrollHeight - node.scrollTop - node.clientHeight < FOLLOW_SLACK
      }}
      className={cx(
        "m-0 max-h-[45dvh] min-h-24 overflow-auto rounded-lg bg-terminal p-3 font-mono text-[12px] leading-5 break-words whitespace-pre-wrap text-terminal-fg [overflow-wrap:anywhere]",
        "outline-hidden focus-visible:ring-2 focus-visible:ring-focus",
        className,
      )}
    >
      {text === "" ? <span className="text-terminal-dim">{empty}</span> : text}
      {note === undefined ? null : <span className="mt-2 block text-terminal-dim">{note}</span>}
    </pre>
  )
}
