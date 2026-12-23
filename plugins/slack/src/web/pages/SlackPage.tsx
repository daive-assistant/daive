import { pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  EmptyState,
  IconButton,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  SegmentedControl,
  SyncStatus,
  useNow,
} from "@daive/sdk/ui"
import {
  loadableOf,
  navigate,
  oneOfParam,
  paramsOf,
  type QueryCodec,
  searchOf,
  syncLineOf,
  usePageContext,
  useRouteQuery,
  useShortcut,
  vaultAtom,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUp, Link2, MessagesSquare, Plug } from "lucide-react"
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { SlackMessages } from "../../messages.ts"
import type { Feed, FeedMessage, SlackState } from "../../shared/index.ts"
import { FOLLOW_ROUTE, SlackPlugin } from "../../shared/index.ts"
import { type FeedLook, FeedRow, type FeedRowProps } from "../components/FeedRow.tsx"
import { FollowedStrip } from "../components/FollowedStrip.tsx"
import { focusedLink, openFocused, replyToFocused } from "../components/focused.ts"
import { OpenThreadDialog } from "../components/OpenThreadDialog.tsx"
import { CONNECT_HREF, Trouble } from "../components/Trouble.tsx"
import { useReply } from "../components/useReply.tsx"
import { useThreads } from "../components/useThreads.tsx"
import { feedAtom, refreshAtom, slackAtom, socketAtom, syncAtom } from "../data/slack.ts"
import { SHOWS, type Show, type Shown, shownOf, stretchesOf, threadOf } from "../model/feed.ts"
import { isClosed, obstacleOf } from "../model/tokens.ts"

/** The page's address: `?show=forMe`, everything without it. */
const CODEC: QueryCodec<{ readonly show: Show }> = {
  decode: (params) => ({ show: oneOfParam(params, "show", SHOWS) ?? "all" }),
  encode: ({ show }) => searchOf(paramsOf({ show: show === "all" ? null : show })),
}

/** How far from the top is still the top. */
const TOP_PX = 8

/** `Live`, or how Daive asks instead: the line every plugin has. */
const LiveLine = () => {
  const [status] = useAtomValue(syncAtom)
  const socket = useAtomValue(socketAtom)
  const now = useNow()
  const refresh = useAtomSet(refreshAtom)
  if (status === undefined) return null
  const line = syncLineOf(status, socket, now)
  return (
    <SyncStatus
      tone={line.tone}
      label={<TextView text={line.text} />}
      detail={status.message === null ? undefined : <TextView text={status.message} />}
      onRefresh={() => refresh({ payload: { id: status.id } })}
    />
  )
}

/**
 * What stands above the feed. As it comes, grows or goes while I read further down, the feed scrolls
 * as much, so that what I read stays where it is.
 */
const AboveFeed = ({
  scroller,
  children,
}: {
  readonly scroller: RefObject<HTMLDivElement | null>
  readonly children: ReactNode
}) => {
  const box = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (element === null) return
    let height = element.offsetHeight
    const watching = new ResizeObserver(() => {
      const moved = element.offsetHeight - height
      height += moved
      const feed = scroller.current
      if (moved === 0 || feed === null || feed.scrollTop <= TOP_PX) return
      // Never as far as the top, which would draw what came since.
      feed.scrollTop = Math.max(TOP_PX + 1, feed.scrollTop + moved)
    })
    watching.observe(element)
    return () => watching.disconnect()
  }, [scroller])
  return (
    <div ref={box} data-above-feed="" className="shrink-0 px-5 pt-1 pb-3 empty:hidden lg:px-6">
      {children}
    </div>
  )
}

/** Where Slack may have been missed, a line across the feed. */
const GapLines = ({ gaps, now }: { readonly gaps: Feed["gaps"]; readonly now: number }) => {
  const t = useT(SlackMessages)
  return gaps.map((one) => (
    <p
      key={one.to}
      data-gap={one.to}
      className="flex items-center gap-3 py-1 text-small text-secondary before:h-px before:min-w-4 before:flex-1 before:bg-strong after:h-px after:min-w-4 after:flex-1 after:bg-strong"
    >
      <span className="text-center">{t("feed.gap", { from: one.from, to: one.to, now })}</span>
    </p>
  ))
}

/** The quarter of an hour of `at`: where every time zone starts its days. */
const quarterOf = (at: number): number => at - (at % 900_000)

const NO_THREAD: ReadonlyArray<FeedMessage> = []

/** Nothing to show there, and why. */
const Nothing = ({ show }: { readonly show: Show }) => {
  const t = useT(SlackMessages)
  if (show === "all") return <EmptyState icon={MessagesSquare} title={t("feed.empty")} />
  return show === "forMe" ? (
    <EmptyState title={t("feed.empty.forMe")} description={t("feed.empty.forMe.help")} />
  ) : (
    <EmptyState title={t(`feed.empty.${show}`)} />
  )
}

/** The lines, cut where Slack was missed. */
const Lines = ({
  shown: { feed, lines, gaps },
  show,
  slack,
  onOpenThread,
  onReply,
}: {
  readonly shown: Shown
  readonly show: Show
  readonly slack: SlackState
  readonly onOpenThread: (link: string) => void
  readonly onReply: FeedRowProps["onReply"]
}) => {
  const t = useT(SlackMessages)
  // Only its day is read: a row is not drawn again at each tick of the clock.
  const now = quarterOf(useNow())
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
  const stretches = useMemo(() => stretchesOf(lines, gaps), [lines, gaps])
  const { people, channels } = feed
  const look = useMemo(
    (): FeedLook => ({
      space: slack.who?.space ?? null,
      me: slack.who?.me.id ?? null,
      people,
      channels,
    }),
    [slack.who, people, channels],
  )
  if (lines.length === 0) {
    return (
      <>
        <GapLines gaps={gaps} now={now} />
        <Nothing show={show} />
      </>
    )
  }
  return (
    <>
      <List
        aria-label={t("feed.label")}
        items={lines}
        getKey={(line) => line.id}
        grouped={(line) => stretches.of.get(line.id) ?? ""}
        groupLabel={(name, _count, id) => {
          const above = stretches.above.get(name) ?? []
          return above.length === 0 ? (
            <h2 id={id} className="sr-only">
              {t("feed.label")}
            </h2>
          ) : (
            <div id={id}>
              <GapLines gaps={above} now={now} />
            </div>
          )
        }}
        renderRow={(line) => {
          const open = unfolded.has(line.id)
          return (
            <FeedRow
              line={line}
              look={look}
              now={now}
              open={open}
              onToggle={toggle}
              onOpenThread={onOpenThread}
              onReply={onReply}
              thread={open && line._tag === "Message" ? threadOf(feed, line.message) : NO_THREAD}
            />
          )
        }}
      />
      <GapLines gaps={stretches.after} now={now} />
    </>
  )
}

/**
 * `Slack`: what happens in my channels as it happens, the newest first. The words are in memory
 * only. Away from the top, nothing moves: what comes is counted, and shown when I ask for it.
 */
export const SlackPage = (): ReactNode => {
  const t = useT(SlackMessages)
  const [{ show }, update] = useRouteQuery(CODEC)
  usePageContext({
    owner: SlackPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("activity"), show: pageField.technical(show) },
  })
  useShortcut(
    {
      id: "slack.open",
      keys: ["o"],
      scope: "list",
      group: SlackMessages.text("shortcut.group"),
      label: SlackMessages.text("shortcut.open"),
      run: openFocused,
    },
    [],
  )
  useShortcut(
    {
      id: "slack.reply",
      keys: ["r"],
      scope: "list",
      group: SlackMessages.text("shortcut.group"),
      label: SlackMessages.text("shortcut.reply"),
      run: replyToFocused,
    },
    [],
  )
  const [pasting, setPasting] = useState(false)
  const { show: openThread, work } = useThreads()
  const { replyTo, dialog } = useReply()
  /** What had the focus when the dialog opened by its key: it has it again after. */
  const before = useRef<HTMLElement | null>(null)
  useShortcut(
    {
      id: "slack.paste",
      keys: ["p"],
      scope: "list",
      group: SlackMessages.text("shortcut.group"),
      label: SlackMessages.text("shortcut.paste"),
      run: () => {
        before.current = document.activeElement as HTMLElement | null
        setPasting(true)
      },
    },
    [],
  )
  useShortcut(
    {
      id: "slack.work",
      keys: ["w"],
      scope: "list",
      group: SlackMessages.text("shortcut.group"),
      label: SlackMessages.text("shortcut.work"),
      run: () => {
        const link = focusedLink()
        if (link !== undefined) void work(link)
      },
    },
    [work],
  )
  useShortcut(
    {
      id: "slack.follow",
      keys: ["f"],
      scope: "list",
      group: SlackMessages.text("shortcut.group"),
      label: SlackMessages.text("shortcut.follow"),
      run: () => navigate(FOLLOW_ROUTE),
    },
    [],
  )
  const connected = loadableOf(
    AsyncResult.all([useAtomValue(slackAtom), useAtomValue(vaultAtom)] as const),
  )
  const read = useAtomValue(feedAtom)
  const feed = AsyncResult.isSuccess(read) ? read.value : null

  const scroller = useRef<HTMLDivElement | null>(null)
  /** The feed as it was when I left the top; `null` at the top. */
  const [held, setHeld] = useState<Feed | null>(null)
  /** The button of the new messages leaves once pressed: the first of them takes its focus. */
  const wantsFirst = useRef(false)
  useLayoutEffect(() => {
    if (held !== null || !wantsFirst.current) return
    wantsFirst.current = false
    scroller.current?.querySelector<HTMLElement>("[data-list-key]")?.focus({ preventScroll: true })
  }, [held])
  const toTop = () => {
    setHeld(null)
    if (scroller.current !== null) scroller.current.scrollTop = 0
  }
  const onScroll = () => {
    const isTop = (scroller.current?.scrollTop ?? 0) <= TOP_PX
    setHeld((before) => (isTop ? null : (before ?? feed)))
  }
  const shown = useMemo(
    () => (feed === null ? null : shownOf(feed, held, show)),
    [feed, held, show],
  )
  const fresh = shown?.fresh ?? 0

  const ready =
    connected._tag === "Ready"
      ? connected.value
      : connected._tag === "Failed"
        ? (connected.previous?.value ?? null)
        : null
  const isNew = ready !== null && !ready[0].userToken && !isClosed(ready[1])
  return (
    <Page
      width="fill"
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          actions={
            isNew ? undefined : (
              <>
                <LiveLine />
                <Button
                  icon={Link2}
                  shortcut="p"
                  onClick={(event) => {
                    before.current = event.currentTarget
                    setPasting(true)
                  }}
                >
                  {t("open.action")}
                </Button>
                <IconButton icon={Plug} label={t("feed.connection")} href={CONNECT_HREF} />
              </>
            )
          }
          toolbar={
            isNew ? undefined : (
              <SegmentedControl
                aria-label={t("show.label")}
                size="sm"
                value={show}
                onChange={(next) => {
                  update((now) => ({ ...now, show: next }))
                  toTop()
                }}
                options={SHOWS.map((value) => ({
                  value,
                  label: t(`show.${value}`),
                  ...(value === "forMe" && feed !== null
                    ? {
                        count: feed.waiting.length,
                        hint: t("show.forMe.hint", { count: feed.waiting.length }),
                      }
                    : {}),
                }))}
              />
            )
          }
        />
      }
    >
      {pasting ? (
        <OpenThreadDialog
          onClose={() => setPasting(false)}
          returnFocus={() => before.current?.focus()}
        />
      ) : null}
      {dialog}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {ready === null || isNew ? null : (
          <AboveFeed scroller={scroller}>
            <Trouble slack={ready[0]} obstacle={obstacleOf(...ready)} />
          </AboveFeed>
        )}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            ref={scroller}
            onScroll={onScroll}
            data-feed-scroll=""
            className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-8 lg:px-6"
          >
            <AsyncContent
              state={connected}
              skeleton={<ListSkeleton rows={6} />}
              errorTitle={t("error.state")}
            >
              {([slack, vault]) =>
                !slack.userToken && !isClosed(vault) ? (
                  <EmptyState
                    size="hero"
                    icon={MessagesSquare}
                    title={t("feed.connect")}
                    description={t("feed.connect.help")}
                    primary={
                      <Button variant="primary" href={CONNECT_HREF}>
                        {t("feed.connect.action")}
                      </Button>
                    }
                  />
                ) : (
                  <AsyncContent
                    state={loadableOf(read)}
                    skeleton={<ListSkeleton rows={6} />}
                    errorTitle={t("error.feed")}
                  >
                    {(value) => (
                      <Lines
                        shown={shown ?? shownOf(value, held, show)}
                        show={show}
                        slack={slack}
                        onOpenThread={openThread}
                        onReply={replyTo}
                      />
                    )}
                  </AsyncContent>
                )
              }
            </AsyncContent>
          </div>
          {fresh === 0 ? null : (
            <div role="status" className="absolute inset-x-0 top-2 z-10 flex justify-center">
              <Button
                variant="primary"
                size="sm"
                icon={ArrowUp}
                onClick={() => {
                  wantsFirst.current = true
                  toTop()
                }}
              >
                {t("feed.fresh", { count: fresh })}
              </Button>
            </div>
          )}
        </div>
        {ready === null || isNew ? null : <FollowedStrip placed={ready[0].who !== null} />}
      </div>
    </Page>
  )
}
