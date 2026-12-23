import { useT } from "@daive/sdk/i18n/react"
import { Avatar, Button, CopyButton, Dot } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { MessagesSquare, TriangleExclamationPoint, X } from "lucide-react"
import { useState } from "react"
import { SlackMessages } from "../../messages.ts"
import { threadRoute, tsOfMs, type WatchView } from "../../shared/index.ts"
import { When } from "./FeedRow.tsx"
import { ReplyField, useSendReply } from "./ReplyField.tsx"

/**
 * A reply Claude proposes: whom it answers, why, and its text in a field, which I correct and send.
 * What I typed stays when Claude proposes another one to the same thread.
 */
export const ReplyRow = ({
  reply,
  to,
  channel,
  outside,
  now,
  onDismiss,
}: {
  readonly reply: WatchView["replies"][number]
  /** Whom it answers; `null` when Daive does not know. */
  readonly to: string | null
  /** The channel's name, as it is shown. */
  readonly channel: string
  /** Another organization reads it too. */
  readonly outside: boolean
  readonly now: number
  readonly onDismiss: (id: string) => void
}) => {
  const t = useT(SlackMessages)
  const whom = to === null ? t("reply.toThread") : t("reply.to", { name: to })
  /** What I made of it; `null` while it is as Claude wrote it. */
  const [typed, setTyped] = useState<string | null>(null)
  const body = typed ?? reply.body
  const sending = useSendReply({ thread: reply.thread, proposal: reply.id })
  return (
    <div data-reply={reply.id} className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3">
      <Avatar name={to ?? channel} size="lg" labelled={false} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-small text-secondary">
          <span className="font-medium text-primary">{whom}</span>
          <Dot />
          <When ts={tsOfMs(reply.at)} now={now} />
          {reply.why.trim() === "" ? null : (
            <>
              <Dot />
              <span className="min-w-0 break-words">{t("reply.why", { why: reply.why })}</span>
            </>
          )}
        </div>
        {reply.moved ? (
          <p className="flex items-center gap-1.5 text-small text-warning">
            <TriangleExclamationPoint aria-hidden className="size-3.5 shrink-0" />
            {t("reply.moved")}
          </p>
        ) : null}
        <ReplyField
          label={whom}
          value={body}
          onChange={(next) => setTyped(next === reply.body ? null : next)}
          channel={channel}
          outside={outside}
          reply={sending}
          minRows={2}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          {typed === null ? null : (
            <Button
              size="sm"
              variant="ghost"
              disabled={sending.sending}
              onClick={() => {
                setTyped(null)
                sending.forget()
              }}
            >
              {t("reply.reset")}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={MessagesSquare}
            href={hrefOf(threadRoute(reply.thread))}
          >
            {t("reply.thread")}
          </Button>
          <CopyButton value={body} label={t("reply.copy")} variant="secondary" showSaid />
          <Button
            size="sm"
            icon={X}
            shortcut="e"
            disabled={sending.sending}
            onClick={() => onDismiss(reply.id)}
          >
            {t("reply.dismiss")}
          </Button>
          <Button
            size="sm"
            variant="primary"
            shortcut="Mod+Enter"
            disabled={body.trim() === "" || !sending.allowed}
            pending={sending.sending}
            onClick={() => void sending.send(body)}
          >
            {t("reply.send")}
          </Button>
        </div>
      </div>
    </div>
  )
}
