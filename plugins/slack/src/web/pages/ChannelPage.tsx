import { pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Button,
  Diff,
  diffHunks,
  EmptyState,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  toast,
  useNow,
} from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import {
  catalogValueAtom,
  causeTextOf,
  hrefOf,
  loadableOf,
  type PageProps,
  pluginRoute,
  usePaceWords,
  usePageContext,
  useShortcut,
  vaultAtom,
  WhatRanHere,
  workspacesAtom,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, Pause, Play, Settings2 } from "lucide-react"
import { type ReactNode, useCallback, useMemo, useState } from "react"
import { SlackMessages } from "../../messages.ts"
import {
  CHANNEL_KIND,
  channelSettingsRoute,
  SlackPlugin,
  type WatchView,
} from "../../shared/index.ts"
import { type FeedLook, FeedRow } from "../components/FeedRow.tsx"
import { openFocused, replyToFocused } from "../components/focused.ts"
import { MissingWatch } from "../components/MissingWatch.tsx"
import { ReplyRow } from "../components/ReplyRow.tsx"
import { StatusMark } from "../components/StatusMark.tsx"
import { StatusNotice } from "../components/StatusNotice.tsx"
import { Trouble } from "../components/Trouble.tsx"
import { useReply } from "../components/useReply.tsx"
import { useThreads } from "../components/useThreads.tsx"
import { useWatch } from "../components/useWatch.ts"
import {
  dismissReplyAtom,
  feedAtom,
  pauseWatchAtom,
  slackAtom,
  watchesAtom,
} from "../data/slack.ts"
import { linesOf, threadOf } from "../model/feed.ts"
import { obstacleOf } from "../model/tokens.ts"
import { answeredBy, proposedOf } from "../model/watch.ts"

const LIST_HREF = hrefOf(pluginRoute(SlackPlugin.id, "/"))

/** The messages shown under the brief, at most. */
const LIVE_MAX = 50

const NOBODY = {}

/** What Claude keeps up to date, and what it changed the last time. */
const Brief = ({ brief }: { readonly brief: WatchView["brief"] }): ReactNode => {
  const t = useT(SlackMessages)
  const [comparing, setComparing] = useState(false)
  if (brief === null) {
    return (
      <Section title={t("page.brief")}>
        <EmptyState
          size="section"
          title={t("page.brief.none")}
          description={t("page.brief.none.help")}
        />
      </Section>
    )
  }
  const { before, text } = brief
  const hunks = comparing && before !== null ? diffHunks(before, text) : null
  return (
    <Section
      title={t("page.brief")}
      actions={
        before === null ? undefined : (
          <Button size="sm" aria-pressed={comparing} onClick={() => setComparing(!comparing)}>
            {t(comparing ? "page.changed.hide" : "page.changed")}
          </Button>
        )
      }
    >
      <div data-brief="">
        {hunks === null ? (
          <Markdown source={text} />
        ) : hunks.length === 0 ? (
          <p className="text-body text-secondary">{t("page.changed.same")}</p>
        ) : (
          <Diff hunks={hunks} numbered={false} wrap />
        )}
      </div>
    </Section>
  )
}

/** The reply whose row has the focus, else the only one; none while a row of another list has it. */
const replyUnderFocus = (replies: ReadonlyArray<{ readonly id: string }>): string | undefined => {
  const row = document.activeElement?.closest("[data-list-key]")
  if (row != null) return row.querySelector<HTMLElement>("[data-reply]")?.dataset.reply
  return replies.length === 1 ? replies[0]?.id : undefined
}

/** `Enter` on the row of a reply: its text, to correct it or send it. */
const focusReply = (id: string) =>
  document.querySelector<HTMLTextAreaElement>(`[data-reply="${CSS.escape(id)}"] textarea`)?.focus()

/** What is written in the channel, as it happens, the newest first. */
const Live = ({ channel, look }: { readonly channel: string; readonly look: FeedLook }) => {
  const t = useT(SlackMessages)
  const now = useNow()
  const read = useAtomValue(feedAtom)
  const { show } = useThreads()
  const { replyTo, dialog } = useReply()
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const toggle = useCallback(
    (id: string) =>
      setUnfolded((before) => {
        const next = new Set(before)
        if (!next.delete(id)) next.add(id)
        return next
      }),
    [],
  )
  const openThread = useCallback((link: string) => void show(link), [show])
  const feed = AsyncResult.isSuccess(read) ? read.value : null
  const lines = useMemo(
    () =>
      feed === null
        ? []
        : linesOf(feed, "all").filter(
            (one) => one._tag === "Message" && one.message.channel === channel,
          ),
    [feed, channel],
  )
  return (
    <Section title={t("page.live")}>
      {dialog}
      <AsyncContent
        state={loadableOf(read)}
        skeleton={<ListSkeleton rows={4} />}
        errorTitle={t("error.feed")}
      >
        {(value) =>
          lines.length === 0 ? (
            <EmptyState size="section" title={t("page.live.none")} />
          ) : (
            <>
              <List
                aria-label={t("feed.label")}
                items={lines.slice(0, LIVE_MAX)}
                getKey={(line) => line.id}
                renderRow={(line) => {
                  const open = unfolded.has(line.id)
                  return (
                    <FeedRow
                      line={line}
                      look={look}
                      now={now}
                      open={open}
                      onToggle={toggle}
                      onOpenThread={openThread}
                      onReply={replyTo}
                      thread={open && line._tag === "Message" ? threadOf(value, line.message) : []}
                    />
                  )
                }}
              />
              {lines.length <= LIVE_MAX ? null : (
                <p className="pt-2 text-small text-secondary">
                  {t("page.live.more", { count: LIVE_MAX })}
                </p>
              )}
            </>
          )
        }
      </AsyncContent>
    </Section>
  )
}

/** How I follow it, and what ran on it. */
const Around = ({ watch }: { readonly watch: WatchView }) => {
  const t = useT(SlackMessages)
  const paceWords = usePaceWords()
  const catalog = useAtomValue(catalogValueAtom)
  const workspaces = useAtomValue(workspacesAtom)
  const agent = catalog?.launchables.find(
    ({ subject }) => subject.kind === "agent" && subject.name === watch.agent,
  )
  const folder = AsyncResult.isSuccess(workspaces)
    ? workspaces.value.find((one) => one.id === watch.workspace)
    : undefined
  const { quietMs, atMostMs, perDay } = watch
  return (
    <>
      <Section title={t("page.how")}>
        <dl className="flex flex-col gap-3 text-small text-secondary">
          <div>
            <dt>{t("page.agent")}</dt>
            <dd className="text-body break-words text-primary">
              {agent?.editor === undefined ? (
                watch.agent
              ) : (
                <a
                  href={hrefOf(agent.editor)}
                  className="rounded-sm text-link underline underline-offset-3"
                >
                  <TextView text={agent.label} />
                </a>
              )}
            </dd>
          </div>
          <div>
            <dt>{t("page.folder")}</dt>
            <dd className="text-body break-words text-primary">
              {folder === undefined && AsyncResult.isSuccess(workspaces)
                ? t("page.folderGone")
                : (folder?.name ?? watch.workspace)}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            {paceWords({ gather: { quietMs, atMostMs }, perDay }).map((words) => (
              <dd key={words}>{words}</dd>
            ))}
          </div>
        </dl>
      </Section>
      <WhatRanHere target={{ kind: CHANNEL_KIND, id: watch.channel }} />
    </>
  )
}

const Followed = ({ watch }: { readonly watch: WatchView }): ReactNode => {
  const t = useT(SlackMessages)
  const { channel, brief } = watch
  const slack = useAtomValue(slackAtom)
  const vault = useAtomValue(vaultAtom)
  const read = useAtomValue(feedAtom)
  const connected = AsyncResult.isSuccess(slack) ? slack.value : null
  const feed = AsyncResult.isSuccess(read) ? read.value : null
  const around = useWatch(watch, connected !== null && connected.who !== null)
  const { name, place, status, start, now } = around

  const pause = useAtomSet(pauseWatchAtom, { mode: "promiseExit" })
  const dismiss = useAtomSet(dismissReplyAtom, { mode: "promiseExit" })
  const [pausing, setPausing] = useState(false)
  const sayWhy = (exit: Exit.Exit<unknown, unknown>) => {
    if (Exit.isFailure(exit)) {
      toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
    }
  }
  const onPause = async () => {
    setPausing(true)
    const exit = await pause({ payload: { channel, paused: !watch.paused } })
    setPausing(false)
    sayWhy(exit)
  }
  const onDismiss = async (reply: string) => sayWhy(await dismiss({ payload: { channel, reply } }))

  const replies = proposedOf(watch)
  const group = SlackMessages.text("shortcut.group")
  useShortcut(
    {
      id: "slack.channel.dismiss",
      keys: ["e"],
      scope: "list",
      group,
      label: SlackMessages.text("shortcut.dismiss"),
      run: () => {
        const reply = replyUnderFocus(replies)
        if (reply !== undefined) void onDismiss(reply)
      },
    },
    [replies],
  )
  useShortcut(
    {
      id: "slack.channel.open",
      keys: ["o"],
      scope: "list",
      group,
      label: SlackMessages.text("shortcut.open"),
      run: openFocused,
    },
    [],
  )
  useShortcut(
    {
      id: "slack.channel.reply",
      keys: ["r"],
      scope: "list",
      group,
      label: SlackMessages.text("shortcut.reply"),
      run: replyToFocused,
    },
    [],
  )
  const look = useMemo(
    (): FeedLook => ({
      space: connected?.who?.space ?? null,
      me: connected?.who?.me.id ?? null,
      people: feed?.people ?? NOBODY,
      channels: feed?.channels ?? NOBODY,
    }),
    [connected, feed],
  )
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={name}
          documentTitle={name}
          breadcrumb={[{ label: t("title"), href: LIST_HREF }]}
          status={status === null ? undefined : <StatusMark status={status} />}
          chips={
            place?.shared === true ? (
              <Badge variant="outline">{t("message.shared")}</Badge>
            ) : undefined
          }
          description={
            brief === null
              ? undefined
              : [
                  t("page.updated", { at: brief.at, now }),
                  ...(around.read === null ? [] : [t("page.read", { count: around.read })]),
                ].join(" · ")
          }
          actions={
            <>
              {brief === null ? null : (
                <Button iconEnd={ArrowUpRight} href={hrefOf(`/runs/${brief.run}`)}>
                  {t("page.run")}
                </Button>
              )}
              <Button
                icon={watch.paused ? Play : Pause}
                pending={pausing}
                onClick={() => void onPause()}
              >
                {t(watch.paused ? "page.resume" : "page.pause")}
              </Button>
              <Button icon={Settings2} href={hrefOf(channelSettingsRoute(channel))}>
                {t("page.settings")}
              </Button>
            </>
          }
        />
      }
      aside={<Around watch={watch} />}
    >
      <div className="flex min-w-0 flex-col gap-3 empty:hidden">
        {connected === null || !AsyncResult.isSuccess(vault) ? null : (
          <Trouble slack={connected} obstacle={obstacleOf(connected, vault.value)} />
        )}
        <StatusNotice watch={watch} status={status} start={start} now={now} />
      </div>
      <Brief brief={brief} />
      <Section
        title={t("page.replies")}
        count={replies.length === 0 ? undefined : replies.length}
        description={t("page.replies.help")}
      >
        {replies.length === 0 ? (
          <p className="text-body text-secondary">{t("page.replies.none")}</p>
        ) : (
          <List
            aria-label={t("page.replies")}
            items={replies}
            // One a thread: what I typed there outlives the one Claude proposes next.
            getKey={(one) => one.thread}
            onOpen={(one) => focusReply(one.id)}
            renderRow={(one) => {
              const to = feed === null ? null : answeredBy(feed, one.thread)
              return (
                <ReplyRow
                  reply={one}
                  to={to === null ? null : (feed?.people[to] ?? to)}
                  channel={name}
                  outside={place?.shared === true}
                  now={now}
                  onDismiss={(id) => void onDismiss(id)}
                />
              )
            }}
          />
        )}
      </Section>
      <Live channel={channel} look={look} />
    </Page>
  )
}

/**
 * `/channel/<id>`: a channel I follow. What Claude keeps of it, the replies it proposes, and what is
 * written there as it happens.
 */
export const ChannelPage = ({ params }: PageProps): ReactNode => {
  const id = params.id ?? ""
  const t = useT(SlackMessages)
  usePageContext({
    owner: SlackPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("channel") },
  })
  const state = loadableOf(useAtomValue(watchesAtom))
  const breadcrumb = [{ label: t("title"), href: LIST_HREF }]
  const view =
    state._tag === "Ready"
      ? state.value
      : state._tag === "Failed"
        ? state.previous?.value
        : undefined
  if (view === undefined) {
    return (
      <Page
        header={
          <PageHeader
            size="detail"
            title={t("kind.channel")}
            documentTitle={t("kind.channel")}
            breadcrumb={breadcrumb}
          />
        }
      >
        <AsyncContent
          state={state}
          skeleton={<ListSkeleton rows={6} />}
          errorTitle={t("followed.error")}
        >
          {() => null}
        </AsyncContent>
      </Page>
    )
  }
  const watch = view.watches.find((one) => one.channel === id)
  if (watch !== undefined) return <Followed key={id} watch={watch} />
  return <MissingWatch id={id} view={view} />
}
