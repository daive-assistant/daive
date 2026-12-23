import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Textarea, toast } from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { type KeyboardEvent, type Ref, useId, useRef, useState } from "react"
import { SlackMessages } from "../../messages.ts"
import { SlackPlugin } from "../../shared/index.ts"
import { sendReplyAtom, slackAtom } from "../data/slack.ts"
import { CONNECT_HREF, isScope } from "./Trouble.tsx"

const SETTINGS_HREF = hrefOf(`/settings/plugins/${SlackPlugin.id}`)

/** Sends a reply in `thread`, once at a time: why the last one did not leave stays until I type. */
export const useSendReply = ({
  thread,
  proposal,
  onSent,
}: {
  readonly thread: string
  /** The reply Claude proposed there, when it is the one I send. */
  readonly proposal?: string
  readonly onSent?: () => void
}) => {
  const t = useT(SlackMessages)
  const post = useAtomSet(sendReplyAtom, { mode: "promiseExit" })
  const slack = useAtomValue(slackAtom)
  const [sending, setSending] = useState(false)
  const [refusal, setRefusal] = useState<Text | null>(null)
  /** Known at once, where a state is known at the next render: two presses send one reply. */
  const busy = useRef(false)
  const allowed = !AsyncResult.isSuccess(slack) || slack.value.writes
  const send = async (body: string) => {
    if (busy.current || !allowed || body.trim() === "") return
    busy.current = true
    setSending(true)
    setRefusal(null)
    const exit = await post({
      payload: { thread, body, ...(proposal === undefined ? {} : { proposal }) },
    })
    busy.current = false
    setSending(false)
    if (Exit.isFailure(exit)) return setRefusal(causeTextOf(exit.cause))
    toast({ tone: "success", title: t("reply.sent") })
    onSent?.()
  }
  return { allowed, sending, refusal, send, forget: () => setRefusal(null) }
}

/**
 * The text that leaves, to the letter, then who sees it and under what name; `Mod+Enter` sends it.
 * Why it cannot leave, or did not, is said under it with the way out.
 */
export const ReplyField = ({
  label,
  value,
  onChange,
  channel,
  outside,
  reply,
  minRows,
  ref,
}: {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  /** The channel's name, as it is shown. */
  readonly channel: string
  /** Another organization reads it too. */
  readonly outside: boolean
  readonly reply: ReturnType<typeof useSendReply>
  readonly minRows: number
  readonly ref?: Ref<HTMLTextAreaElement>
}) => {
  const t = useT(SlackMessages)
  const id = useId()
  const { allowed, sending, refusal, send, forget } = reply
  const why = allowed ? refusal : SlackMessages.text("write.off")
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
    if (event.nativeEvent.isComposing) return
    event.preventDefault()
    if (!event.repeat) void send(value)
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Textarea
        ref={ref ?? null}
        aria-label={label}
        aria-describedby={why === null ? `${id}-seen` : `${id}-seen ${id}-why`}
        invalid={allowed && refusal !== null}
        readOnly={sending}
        autosize={{ minRows, maxRows: 14 }}
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
          forget()
        }}
        onKeyDown={onKeyDown}
      />
      <p id={`${id}-seen`} className="text-small text-secondary">
        {t(outside ? "reply.seenOutside" : "reply.seenBy", { channel })}. {t("reply.app")}
      </p>
      {why === null ? null : (
        <div
          role={allowed ? "alert" : undefined}
          className="flex flex-wrap items-center gap-2 text-small"
        >
          <p id={`${id}-why`} className={allowed ? "text-danger" : "text-secondary"}>
            <TextView text={why} />
          </p>
          {allowed ? (
            isScope(why) ? (
              <Button size="sm" href={`${CONNECT_HREF}?manifest`}>
                {t("state.showManifest")}
              </Button>
            ) : null
          ) : (
            <Button size="sm" href={SETTINGS_HREF}>
              {t("reply.allow")}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
