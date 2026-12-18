import { useAtomValue } from "@effect/atom-react"
import { type ReactNode, useCallback, useContext } from "react"
import { type Margin, marginAtom } from "../../data/work.ts"
import { gutterOf } from "../../model/threads.ts"
import { ConversationSession } from "./folds.tsx"
import { Gutter } from "./Gutter.tsx"
import { LAZY_BLOCK } from "./Messages.tsx"

/**
 * One row of the conversation with its piece of the margin: a thread is the run of these pieces,
 * and lives through a resize, a fold or a search without measuring anything. The space under a
 * row is its own padding (`pb-2.5`, `pb-4`), never a gap that would cut the lines. The row reads
 * of the threads and their ticks only its gutter's code: a thread that moves elsewhere draws it not again, and
 * what the row holds (`children`) is never drawn again for its margin.
 */
export const Row = ({
  first,
  last,
  head = false,
  tail = false,
  lazy = false,
  className = "pb-2.5",
  children,
}: {
  /** The first `seq` the row holds; a fraction between two for a row that holds none. */
  readonly first: number
  /** Its last `seq`; `null` for the row being written. */
  readonly last: number | null
  readonly head?: boolean
  readonly tail?: boolean
  /** Out of sight, the browser skips its drawing (`content-visibility`), margin included. */
  readonly lazy?: boolean
  readonly className?: string
  readonly children?: ReactNode
}) => {
  const session = useContext(ConversationSession)
  const select = useCallback(
    (margin: Margin) => gutterOf(margin.threads, margin.ticks, first, last),
    [first, last],
  )
  const code = useAtomValue(marginAtom(session), select)
  return (
    <div
      data-row=""
      data-first={first}
      data-last={last ?? ""}
      data-gutter={code}
      className={`relative pl-3.5 @xl:pl-14 ${lazy ? LAZY_BLOCK : ""} ${className}`}
    >
      <Gutter code={code} head={head} tail={tail} />
      <div className="min-w-0">{children}</div>
    </div>
  )
}
