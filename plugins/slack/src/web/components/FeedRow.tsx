import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Avatar, Badge, Button, Dot, IconButton } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Lock,
  MessagesSquare,
  Paperclip,
  Reply,
} from "lucide-react"
import { memo, type ReactNode } from "react"
import { SlackMessages } from "../../messages.ts"
import {
  type FeedChannel,
  type FeedMessage,
  msOfTs,
  type Space,
  threadRoute,
} from "../../shared/index.ts"
import { type Line, slackUrlOf } from "../model/feed.ts"
import { Mrkdwn, type Names } from "./Mrkdwn.tsx"
import type { ReplyTo } from "./ReplyDialog.tsx"

/** What every row of the feed is drawn with. */
export interface FeedLook extends Names {
  readonly space: Space | null
  readonly channels: Readonly<Record<string, FeedChannel>>
}

/** The time of a message, its whole date on hover. */
export const When = ({ ts, now }: { readonly ts: string; readonly now: number }) => {
  const t = useT(SlackMessages)
  const f = useFormatters()
  const at = msOfTs(ts)
  return (
    <time
      dateTime={new Date(at).toISOString()}
      title={f.dateTime(at)}
      className="whitespace-nowrap tabular-nums"
    >
      {t("message.when", { at, now })}
    </time>
  )
}

/** Where it was written: `#backend`, a private channel with its lock, a direct message. */
const Where = ({
  id,
  direct,
  look,
}: {
  readonly id: string
  readonly direct: boolean
  readonly look: FeedLook
}) => {
  const t = useT(SlackMessages)
  const channel = look.channels[id]
  if (direct) return <span>{t("message.direct")}</span>
  if (channel === undefined) return <span>{t("message.left")}</span>
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      {channel.private ? (
        <>
          <Lock aria-hidden className="size-3 shrink-0" />
          <span className="sr-only">{t("message.private")}</span>
        </>
      ) : null}
      <span className="truncate">
        {channel.private ? "" : "#"}
        {channel.name}
      </span>
    </span>
  )
}

export const useNameOf = (look: FeedLook) => {
  const t = useT(SlackMessages)
  return (from: string | null, message?: FeedMessage): string =>
    message?.mine === true
      ? t("message.me")
      : (message?.as ?? (from === null ? t("message.someone") : (look.people[from] ?? from)))
}

/** The names of its files: each opens the message in Slack, which keeps them. */
export const Files = ({
  files,
  url,
}: {
  readonly files: ReadonlyArray<string>
  readonly url: string | null
}) => {
  const t = useT(SlackMessages)
  return (
    <ul className="flex min-w-0 flex-wrap gap-1.5 pt-1">
      {files.map((name, index) => (
        <li key={index} className="min-w-0">
          {url === null ? (
            <span className="inline-flex items-center gap-1 text-small text-secondary">
              <Paperclip aria-hidden className="size-3.5 shrink-0" />
              {name}
            </span>
          ) : (
            <Button
              size="sm"
              icon={Paperclip}
              href={url}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={t("message.file", { name })}
            >
              {name}
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}

export const Words = ({
  message,
  look,
}: {
  readonly message: FeedMessage
  readonly look: FeedLook
}) => {
  const t = useT(SlackMessages)
  if (message.text.trim() !== "") return <Mrkdwn text={message.text} names={look} />
  return message.files.length > 0 ? null : (
    <span className="text-secondary">{t("message.noText")}</span>
  )
}

export interface FeedRowProps {
  readonly line: Line
  readonly look: FeedLook
  readonly now: number
  readonly open: boolean
  readonly onToggle: (id: string) => void
  /** What was heard of its thread, once unfolded. */
  readonly thread: ReadonlyArray<FeedMessage>
  /** Opens its thread, by its address in Slack. */
  readonly onOpenThread: (link: string) => void
  /** My reply in its thread. */
  readonly onReply: (to: ReplyTo) => void
}

/** A line of the feed: who, where and when, then the words, three lines of them until unfolded. */
export const FeedRow = memo(
  ({ line, look, now, open, onToggle, thread, onOpenThread, onReply }: FeedRowProps) => {
    const t = useT(SlackMessages)
    const nameOf = useNameOf(look)
    const message = line._tag === "Message" ? line.message : null
    const at =
      line._tag === "Message"
        ? line.message
        : { channel: line.channel, ts: line.ts, thread: line.thread }
    const url = slackUrlOf(look.space, at)
    const from = line._tag === "Message" ? line.message.from : line.from
    const name = nameOf(from, message ?? undefined)
    const channel = look.channels[at.channel]
    // Not in a direct message, nor in a channel I left.
    const reply =
      channel === undefined || message?.direct === true
        ? null
        : () =>
            onReply({
              thread: at.thread,
              where: channel,
              answered: { from, ts: at.ts, message },
              look,
            })
    return (
      <div
        data-line={line.id}
        data-row-tone={line._tag === "Asked" || line.waits ? "waiting" : undefined}
        className="group/row flex min-w-0 items-start gap-3 px-4 py-2.5"
      >
        <Avatar name={name} size="lg" labelled={false} className="mt-0.5" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-small text-secondary">
            <span className="truncate font-medium text-primary">{name}</span>
            {message?.bot === true ? <Badge>{t("message.app")}</Badge> : null}
            <Dot />
            <Where id={at.channel} direct={message?.direct === true} look={look} />
            <Dot />
            <When ts={line.ts} now={now} />
            {message?.edited === true ? <span>({t("message.edited")})</span> : null}
            {line._tag === "Asked" || line.waits ? (
              <Badge tone="waiting">{t("message.forMe")}</Badge>
            ) : null}
            {message?.reply === true ? <Badge variant="outline">{t("message.reply")}</Badge> : null}
            {message?.direct === true ? <Badge tone="info">{t("message.onlyMe")}</Badge> : null}
            {channel?.shared === true ? (
              <Badge variant="outline">{t("message.shared")}</Badge>
            ) : null}
          </div>
          {message === null ? (
            <p className="text-body text-secondary">{t("message.asked")}</p>
          ) : (
            <>
              <div
                className={`min-w-0 text-body break-words whitespace-pre-wrap text-primary ${open ? "" : "line-clamp-3"}`}
              >
                <Words message={message} look={look} />
              </div>
              {message.files.length === 0 ? null : <Files files={message.files} url={url} />}
              {open ? (
                <Unfolded
                  thread={thread}
                  current={message.id}
                  look={look}
                  now={now}
                  url={url}
                  onOpenThread={message.direct ? null : onOpenThread}
                  onReply={reply}
                />
              ) : null}
            </>
          )}
        </div>
        {/* Out of the way of Tab, as `Enter` and `o` do the same; and no tooltip each, on 500 rows. */}
        <div className="flex shrink-0 items-center gap-1">
          {reply === null ? null : (
            <IconButton
              icon={Reply}
              label={t("reply.title")}
              title={t("reply.title")}
              tooltip={false}
              tabIndex={-1}
              size="sm"
              onClick={reply}
              data-reply-to=""
            />
          )}
          {url === null ? null : (
            <IconButton
              icon={ExternalLink}
              label={t("message.openInSlack")}
              title={t("message.openInSlack")}
              tooltip={false}
              tabIndex={-1}
              size="sm"
              href={url}
              target="_blank"
              data-open-slack=""
              // Enter opens a thread whose words are not here where they are.
              data-row-link={message === null ? "" : undefined}
            />
          )}
          {message === null ? (
            <IconButton
              icon={MessagesSquare}
              label={t("message.openThread")}
              title={t("message.openThread")}
              tooltip={false}
              tabIndex={-1}
              size="sm"
              href={hrefOf(threadRoute(at.thread))}
            />
          ) : (
            <IconButton
              icon={open ? ChevronUp : ChevronDown}
              label={open ? t("message.fold") : t("message.unfold")}
              title={open ? t("message.fold") : t("message.unfold")}
              tooltip={false}
              tabIndex={-1}
              size="sm"
              aria-expanded={open}
              onClick={() => onToggle(message.id)}
              data-row-link=""
            />
          )}
        </div>
      </div>
    )
  },
)
FeedRow.displayName = "FeedRow"

/** Under a message unfolded: its thread as it was heard, and the way to it in Slack. */
const Unfolded = ({
  thread,
  current,
  look,
  now,
  url,
  onOpenThread,
  onReply,
}: {
  readonly thread: ReadonlyArray<FeedMessage>
  readonly current: string
  readonly look: FeedLook
  readonly now: number
  readonly url: string | null
  /** `null` for a direct message, which has no page. */
  readonly onOpenThread: ((link: string) => void) | null
  /** `null` where Daive writes nothing. */
  readonly onReply: (() => void) | null
}): ReactNode => {
  const t = useT(SlackMessages)
  const nameOf = useNameOf(look)
  return (
    <div className="flex min-w-0 flex-col gap-2 pt-2">
      {thread.length === 0 ? null : (
        <ol
          aria-label={t("message.thread")}
          className="flex min-w-0 flex-col gap-1.5 border-l-2 border-strong pl-3"
        >
          {thread.map((one) => (
            <li
              key={one.id}
              aria-current={one.id === current ? "true" : undefined}
              className="min-w-0 text-small break-words whitespace-pre-wrap text-secondary aria-[current]:text-primary"
            >
              <span className="font-medium">{nameOf(one.from, one)}</span>{" "}
              {one.bot ? <Badge>{t("message.app")}</Badge> : null} · <When ts={one.ts} now={now} />
              {one.edited ? ` (${t("message.edited")})` : null}
              {"  "}
              <Words message={one} look={look} />
            </li>
          ))}
        </ol>
      )}
      {url === null ? null : (
        <div className="flex flex-wrap gap-2">
          {onReply === null ? null : (
            <Button size="sm" icon={Reply} shortcut="r" onClick={onReply}>
              {t("reply.action")}
            </Button>
          )}
          {onOpenThread === null ? null : (
            <Button size="sm" icon={MessagesSquare} onClick={() => onOpenThread(url)}>
              {t("message.openThread")}
            </Button>
          )}
          <Button
            size="sm"
            shortcut="o"
            iconEnd={ExternalLink}
            href={url}
            target="_blank"
            rel="noreferrer noopener"
          >
            {t("message.openInSlack")}
          </Button>
        </div>
      )}
    </div>
  )
}
