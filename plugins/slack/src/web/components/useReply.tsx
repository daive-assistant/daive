import { type ReactNode, useCallback, useRef, useState } from "react"
import { ReplyDialog, type ReplyTo } from "./ReplyDialog.tsx"

/** My reply in a thread: what opens its dialog, and the dialog while it is open. */
export const useReply = (): {
  /** Opens it, never for a direct message or a channel I left, where Daive writes nothing. */
  readonly replyTo: (to: ReplyTo) => void
  readonly dialog: ReactNode
} => {
  const [to, setTo] = useState<ReplyTo | null>(null)
  /** What had the focus: it has it again after. */
  const before = useRef<HTMLElement | null>(null)
  const replyTo = useCallback((next: ReplyTo) => {
    before.current = document.activeElement as HTMLElement | null
    setTo(next)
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
