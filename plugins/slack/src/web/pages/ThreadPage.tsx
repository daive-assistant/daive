import { pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Avatar,
  Badge,
  Banner,
  Button,
  EmptyState,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  useNow,
} from "@daive/sdk/ui"
import {
  ActionsMenu,
  ActivityBadge,
  hrefOf,
  loadableOf,
  type PageProps,
  pluginRoute,
  TargetLinks,
  usePageContext,
  useShortcut,
  WhatRanHere,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ExternalLink, MessagesSquare, Play, Reply, Unplug } from "lucide-react"
import type { ReactNode } from "react"
import { SlackMessages } from "../../messages.ts"
import {
  type FeedMessage,
  SlackPlugin,
  THREAD_KIND,
  type ThreadView,
  tsOfThreadId,
} from "../../shared/index.ts"
import { type FeedLook, Files, useNameOf, When, Words } from "../components/FeedRow.tsx"
import { useReply } from "../components/useReply.tsx"
import { useThreads } from "../components/useThreads.tsx"
import { slackAtom, threadAtom } from "../data/slack.ts"
import { answeredIn, slackUrlOf } from "../model/feed.ts"

const LIST_HREF = hrefOf(pluginRoute(SlackPlugin.id, "/"))

const STATE_TONES = { waiting: "waiting", answered: "success", quiet: "neutral" } as const

/** One message of the thread, whole. */
const Message = ({
  message,
  look,
  now,
}: {
  readonly message: FeedMessage
  readonly look: FeedLook
  readonly now: number
}) => {
  const t = useT(SlackMessages)
  const name = useNameOf(look)(message.from, message)
  return (
    <div data-message={message.id} className="flex min-w-0 items-start gap-3 px-4 py-2.5">
      <Avatar name={name} size="lg" labelled={false} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-small text-secondary">
          <span className="truncate font-medium text-primary">{name}</span>
          {message.bot ? <Badge>{t("message.app")}</Badge> : null}
          <When ts={message.ts} now={now} />
          {message.edited ? <span>({t("message.edited")})</span> : null}
        </div>
        <div className="min-w-0 text-body break-words whitespace-pre-wrap text-primary">
          <Words message={message} look={look} />
        </div>
        {message.files.length === 0 ? null : (
          <Files files={message.files} url={slackUrlOf(look.space, message)} />
        )}
      </div>
    </div>
  )
}

/** The thread's messages, the oldest first, or why there is none. */
const Messages = ({
  view,
  look,
  onOpen,
}: {
  readonly view: ThreadView
  readonly look: FeedLook
  readonly onOpen: (() => void) | null
}): ReactNode => {
  const t = useT(SlackMessages)
  const now = useNow()
  const openIt =
    onOpen === null ? undefined : (
      <Button size="sm" onClick={onOpen}>
        {t("thread.open")}
      </Button>
    )
  if (!view.open && view.messages.length === 0 && view.problem === null) {
    return (
      <EmptyState
        icon={MessagesSquare}
        title={t("thread.notOpen")}
        description={t("thread.notOpen.help")}
        primary={openIt}
      />
    )
  }
  const { problem, messages, leftOut, readAt } = view
  return (
    <>
      {problem === null ? null : (
        <Banner tone="danger" icon={Unplug}>
          <TextView text={problem} />
        </Banner>
      )}
      {view.open || readAt === null ? null : (
        <Banner tone="neutral" actions={openIt}>
          {t("thread.closed")}
        </Banner>
      )}
      {leftOut === 0 ? null : (
        <p className="text-small text-secondary">{t("thread.leftOut", { count: leftOut })}</p>
      )}
      {readAt === null && problem === null ? (
        <ListSkeleton rows={4} />
      ) : messages.length === 0 ? null : (
        <List
          aria-label={t("feed.label")}
          items={messages}
          getKey={(one) => one.id}
          renderRow={(one) => <Message message={one} look={look} now={now} />}
        />
      )}
    </>
  )
}

/** What Daive does on the thread, and what it is linked to. */
const Around = ({ id }: { readonly id: string }) => {
  const target = { kind: THREAD_KIND, id }
  return (
    <>
      <ActivityBadge target={target} />
      <TargetLinks target={target} />
      <WhatRanHere target={target} />
    </>
  )
}

/**
 * `/thread/<channel>:<ts>`: a thread, read again while the page shows, its words in memory only. The
 * page opens none by itself: one Claude may not read says so, with the button that opens it.
 */
export const ThreadPage = ({ params }: PageProps): ReactNode => {
  const id = params.id ?? ""
  const t = useT(SlackMessages)
  usePageContext({
    owner: SlackPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("thread") },
  })
  const read = useAtomValue(threadAtom(id))
  const slack = useAtomValue(slackAtom)
  const { show, work } = useThreads()
  const { replyTo, dialog } = useReply()

  const who = AsyncResult.isSuccess(slack) ? slack.value.who : null
  const view = AsyncResult.isSuccess(read) ? read.value : null
  const look: FeedLook = {
    space: who?.space ?? null,
    me: who?.me.id ?? null,
    people: view?.people ?? {},
    channels: view?.channels ?? {},
  }
  const url =
    view === null ? null : slackUrlOf(look.space, { ...view, ts: tsOfThreadId(id), thread: id })
  const channel = view === null ? undefined : view.channels[view.channel]
  const title =
    channel === undefined ? t("thread.title") : t("thread.in", { channel: channel.name })
  const replies = view?.messages.filter((one) => one.reply).length ?? 0

  const group = SlackMessages.text("shortcut.group")
  useShortcut(
    {
      id: "slack.thread.open",
      keys: ["o"],
      scope: "target",
      group,
      label: SlackMessages.text("shortcut.openThread"),
      run: () => {
        if (url !== null) window.open(url, "_blank", "noreferrer,noopener")
      },
    },
    [url],
  )
  const reply = () => {
    if (view === null || channel === undefined) return
    const message = answeredIn(view)
    const answered = message === null ? null : { from: message.from, ts: message.ts, message }
    replyTo({ thread: id, where: channel, answered, look })
  }
  useShortcut(
    {
      id: "slack.thread.reply",
      keys: ["r"],
      scope: "target",
      group,
      label: SlackMessages.text("shortcut.reply"),
      run: reply,
    },
    [id, view, who, replyTo],
  )
  const workOnIt = url === null ? undefined : () => void work(url)
  useShortcut(
    {
      id: "slack.thread.work",
      keys: ["w"],
      scope: "target",
      group,
      label: SlackMessages.text("shortcut.work"),
      run: () => workOnIt?.(),
    },
    [url, work],
  )
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={title}
          documentTitle={title}
          breadcrumb={[{ label: t("title"), href: LIST_HREF }]}
          status={
            view === null || (!view.open && view.messages.length === 0) ? undefined : (
              <Badge tone={STATE_TONES[view.state]}>
                {view.state === "waiting" && view.from !== null
                  ? t("thread.waits", { name: view.people[view.from] ?? view.from })
                  : t(`state.${view.state}`)}
              </Badge>
            )
          }
          chips={
            channel?.shared === true ? (
              <Badge variant="outline">{t("message.shared")}</Badge>
            ) : undefined
          }
          description={
            view === null || view.readAt === null
              ? undefined
              : t("thread.replies", { count: replies + view.leftOut })
          }
          actions={
            url === null ? undefined : (
              <>
                <Button
                  shortcut="o"
                  iconEnd={ExternalLink}
                  href={url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {t("message.openInSlack")}
                </Button>
                {view?.open === true ? (
                  <ActionsMenu
                    targets={[{ kind: THREAD_KIND, id }]}
                    align="end"
                    variant="outline"
                  />
                ) : null}
                {channel === undefined ? null : (
                  <Button icon={Reply} shortcut="r" onClick={reply}>
                    {t("reply.action")}
                  </Button>
                )}
                <Button variant="primary" icon={Play} shortcut="w" onClick={workOnIt}>
                  {t("thread.workOn")}
                </Button>
              </>
            )
          }
        />
      }
      aside={view?.open === true ? <Around id={id} /> : undefined}
    >
      {dialog}
      <AsyncContent
        state={loadableOf(read)}
        skeleton={<ListSkeleton rows={4} />}
        errorTitle={t("thread.error")}
      >
        {(value) => (
          <Messages view={value} look={look} onOpen={url === null ? null : () => void show(url)} />
        )}
      </AsyncContent>
    </Page>
  )
}
