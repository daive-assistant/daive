import { type ReactNode, useCallback, useRef, useState } from "react"
import type { FeedChannel } from "../../shared/index.ts"
import { ReplyDialog, type ReplyTo } from "./ReplyDialog.tsx"

/** My reply in a thread: what opens its dialog, and the dialog while it is open. */
export const useReply = (): {
  /** Opens it; nothing for a direct message or a channel I left, where Daive writes nothing. */
  readonly replyTo: (thread: string, where: FeedChannel | undefined) => void
  readonly dialog: ReactNode
} => {
  const [to, setTo] = useState<ReplyTo | null>(null)
  /** What had the focus: it has it again after. */
  const before = useRef<HTMLElement | null>(null)
  const replyTo = useCallback((thread: string, where: FeedChannel | undefined) => {
    if (where === undefined) return
    before.current = document.activeElement as HTMLElement | null
    setTo({ thread, where })
  }, [])
  return {
    replyTo,
    dialog:
      to === null ? null : (
        <ReplyDialog
          to={to}
          onClose={() => setTo(null)}
          returnFocus={() => before.current?.focus()}
        />
      ),
  }
}
