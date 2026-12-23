import { useT } from "@daive/sdk/i18n/react"
import { Badge, Button, Dialog, Dot, useNow } from "@daive/sdk/ui"
import { useRef, useState } from "react"
import { SlackMessages } from "../../messages.ts"
import type { FeedChannel, FeedMessage } from "../../shared/index.ts"
import { channelLabel } from "../model/watch.ts"
import { type FeedLook, Files, useNameOf, When, Words } from "./FeedRow.tsx"
import { ReplyField, useSendReply } from "./ReplyField.tsx"

/** What I answer: a message, or who waits in the thread when its words are not here. */
export interface Answered {
  readonly from: string | null
  readonly ts: string
  readonly message: FeedMessage | null
}

/** A thread I reply in, of a channel I am in. */
export interface ReplyTo {
  readonly thread: string
  readonly where: FeedChannel
  /** `null` when nothing of the thread was read. */
  readonly answered: Answered | null
  /** The names as they were known then: the feed may forget them while I write. */
  readonly look: FeedLook
}

/** Who I answer and their words, four lines of them: enough to know it is the thread I mean. */
const AnsweredMessage = ({
  answered: { from, ts, message },
  look,
}: {
  readonly answered: Answered
  readonly look: FeedLook
}) => {
  const t = useT(SlackMessages)
  const now = useNow()
  return (
    <figure
      aria-label={t("reply.about")}
      data-answered=""
      className="flex min-w-0 flex-col gap-0.5 border-l-2 border-strong pl-3"
    >
      <figcaption className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-small text-secondary">
        <span className="truncate font-medium text-primary">
          {useNameOf(look)(from, message ?? undefined)}
        </span>
        {message?.bot === true ? <Badge>{t("message.app")}</Badge> : null}
        <Dot />
        <When ts={ts} now={now} />
      </figcaption>
      {message === null ? (
        <p className="text-body text-secondary">{t("message.asked")}</p>
      ) : (
        <>
          <div className="line-clamp-4 min-w-0 text-body break-words whitespace-pre-wrap text-primary">
            <Words message={message} look={look} />
          </div>
          {message.files.length === 0 ? null : <Files files={message.files} url={null} />}
        </>
      )}
    </figure>
  )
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
      <div className="flex min-w-0 flex-col gap-4">
        {to.answered === null ? null : <AnsweredMessage answered={to.answered} look={to.look} />}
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
      </div>
    </Dialog>
  )
}
