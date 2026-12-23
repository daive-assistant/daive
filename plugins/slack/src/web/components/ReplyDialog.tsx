import { useT } from "@daive/sdk/i18n/react"
import { Button, Dialog } from "@daive/sdk/ui"
import { useRef, useState } from "react"
import { SlackMessages } from "../../messages.ts"
import type { FeedChannel } from "../../shared/index.ts"
import { channelLabel } from "../model/watch.ts"
import { ReplyField, useSendReply } from "./ReplyField.tsx"

/** A thread I reply in, of a channel I am in. */
export interface ReplyTo {
  readonly thread: string
  readonly where: FeedChannel
}

/**
 * `r`: my reply in a thread, sent as I wrote it. It holds still while the feed moves behind it, and
 * stays open while the reply leaves: closing would not stop it, and how it ended is said here.
 */
export const ReplyDialog = ({
  to,
  onClose,
  returnFocus,
}: {
  readonly to: ReplyTo
  readonly onClose: () => void
  readonly returnFocus: () => void
}) => {
  const t = useT(SlackMessages)
  const [body, setBody] = useState("")
  const field = useRef<HTMLTextAreaElement | null>(null)
  const reply = useSendReply({ thread: to.thread, onSent: onClose })
  const channel = channelLabel(to.where)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !reply.sending) onClose()
      }}
      returnFocus={returnFocus}
      initialFocus={field}
      title={t("reply.title")}
      description={channel}
      dirty={body.trim() !== "" && !reply.sending}
      footer={
        <>
          <Button variant="secondary" disabled={reply.sending} onClick={onClose}>
            {t("reply.cancel")}
          </Button>
          <Button
            variant="primary"
            shortcut="Mod+Enter"
            disabled={body.trim() === "" || !reply.allowed}
            pending={reply.sending}
            onClick={() => void reply.send(body)}
          >
            {t("reply.send")}
          </Button>
        </>
      }
    >
      <ReplyField
        ref={field}
        label={t("reply.words")}
        value={body}
        onChange={setBody}
        channel={channel}
        outside={to.where.shared}
        reply={reply}
        minRows={4}
      />
    </Dialog>
  )
}
