import { isTextKey, type Text } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  DataList,
  EmptyState,
  ErrorState,
  IconButton,
  RelativeTime,
  SkeletonText,
  useNow,
} from "@daive/sdk/ui"
import {
  ActivityBadge,
  causeTextOf,
  failureTextOf,
  hrefOf,
  SessionLink,
  type TargetDetailProps,
  TargetLinks,
  useHost,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  BellOff,
  CalendarDays,
  ExternalLink,
  Eye,
  EyeOff,
  FileQuestion,
  Lock,
  Plus,
  UserRound,
  X,
} from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { NotionMessages } from "../../messages.ts"
import {
  addressOf,
  type FollowState,
  type NotionReady,
  PAGE_KIND,
  type PageDetail,
  pageLabelOf,
  pageRoute,
  type ReadFailure,
  WATCHED_AT_MOST,
} from "../../shared/index.ts"
import { chosenAtom, notionAtom, openPageAtom, pageAtom } from "../data/notion.ts"
import { followRoute, notionHref, otherValuesOf } from "../model/page.ts"
import { DriftNote, useTellSession } from "./DriftNote.tsx"
import { PageIcon, StatusLabel, useMoment, useTitle, useValueWords } from "./looks.tsx"
import { FailureNotice } from "./Notices.tsx"
import { PageComments, PageText } from "./PageText.tsx"

/**
 * A page of Notion: beside the list (`/page/:id`, the same frame as the list), alone when the
 * window is narrow, and beside a session (`targetLooks.detail`). What Daive holds shows at once,
 * offline too; it is read again while it is on screen. Opening a page shows it to Claude, so only a
 * gesture that names it does: a click on its line, or a button here. Its address alone shows nothing.
 */

/** A small titled block of the page. */
const Part = ({
  title,
  aside,
  children,
}: {
  readonly title: ReactNode
  readonly aside?: ReactNode
  readonly children: ReactNode
}) => (
  <section className="flex min-w-0 flex-col gap-2">
    <h3 className="flex items-center gap-2 font-medium text-small text-tertiary uppercase tracking-wide">
      <span>{title}</span>
      {aside === undefined ? null : <span className="normal-case tracking-normal">{aside}</span>}
    </h3>
    {children}
  </section>
)

/**
 * Whether Claude may read it without asking, until when, and the gesture that shows it; `Follow it`
 * shows it for good, when only my opening of it does.
 */
const ShownLine = ({
  detail,
  followHref,
}: {
  readonly detail: PageDetail
  readonly followHref: string
}) => {
  const t = useT(NotionMessages)
  const host = useHost()
  const open = useAtomSet(openPageAtom, { mode: "promiseExit" })
  const { shown } = detail
  const follow = (
    <Button size="sm" variant="ghost" icon={Plus} href={followHref}>
      {t("follow.followIt")}
    </Button>
  )
  if (shown === null) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-secondary">
        <EyeOff aria-hidden className="size-3.5 shrink-0 text-tertiary" />
        <span>{t("page.shown.not")}</span>
        <Button
          size="sm"
          variant="secondary"
          icon={Eye}
          onClick={() =>
            void open({ payload: { id: detail.page.id } }).then((exit) => {
              const why = failureTextOf(exit)
              if (why !== null) host.toast({ title: why, tone: "danger" })
            })
          }
        >
          {t("page.shown.again")}
        </Button>
        {follow}
      </p>
    )
  }
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-secondary">
      <Eye aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      <span>
        {shown._tag === "Followed"
          ? t("page.shown.followed")
          : shown.until === null
            ? t("page.shown.working")
            : t("page.shown.opened", { at: shown.until })}
      </span>
      {shown._tag === "Followed" ? null : follow}
    </p>
  )
}

/** The properties of a page: its status, who has it, when it is due, then the others by name. */
const Properties = ({
  detail,
  follow,
}: {
  readonly detail: PageDetail
  readonly follow: FollowState | null
}) => {
  const t = useT(NotionMessages)
  const moment = useMoment()
  const words = useValueWords()
  const { page } = detail
  const use = follow?.follow.what._tag === "Database" ? follow.follow.what.use : null
  const others = otherValuesOf(page, detail.database, use === null ? [] : Object.values(use))
  const known = page.status !== null || page.person !== null || page.due !== null
  if (!known && others.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      {known ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-secondary">
          <StatusLabel page={page} />
          {page.person === null ? null : (
            <span className="inline-flex items-center gap-1.5">
              <UserRound aria-hidden className="size-3.5 shrink-0 text-tertiary" />
              <span className="sr-only">{t("follow.person")}</span>
              {page.person}
            </span>
          )}
          {page.due === null ? null : (
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays aria-hidden className="size-3.5 shrink-0 text-tertiary" />
              <span className="sr-only">{t("follow.due")}</span>
              {moment(page.due)}
            </span>
          )}
        </div>
      ) : null}
      {others.length === 0 ? null : (
        <DataList
          items={others.map(({ property, value }) => ({
            id: property.id,
            key: { literal: property.name },
            value: words(value) ?? <span className="text-tertiary">{t("value.empty")}</span>,
          }))}
        />
      )}
    </div>
  )
}

/** Whether the page's failure is said above the list already, unless it says when it was read. */
const saidAbove = ({ failure }: PageDetail, ready: NotionReady | null): boolean =>
  failure !== null && failure.kind !== "unreachable" && failure.kind === ready?.failure?.kind

/** The body of a page: what changed, its properties, its text, what Daive does on it, comments. */
const PageBody = ({
  detail,
  ready,
  failure,
  followHref,
  keys = false,
}: {
  readonly detail: PageDetail
  readonly ready: NotionReady | null
  /** Why what is shown may be old, when nothing else on the screen says it. */
  readonly failure: ReadFailure | null
  /** `Follow`, on this page. */
  readonly followHref: string
  /** Whether its keys are bound here (`PageKeys`). */
  readonly keys?: boolean
}) => {
  const t = useT(NotionMessages)
  const { page, text, shown, work } = detail
  const target = { kind: PAGE_KIND, id: page.id }
  const follow =
    shown?._tag === "Followed"
      ? (ready?.followed.find((one) => one.follow.id === shown.follow) ?? null)
      : null
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {failure === null ? null : (
        <FailureNotice
          failure={failure}
          readAt={text?.readAt ?? null}
          name={pageLabelOf({ ...page, title: page.title || t("page.untitled") })}
          of="page"
        />
      )}
      {detail.drift === null ? null : <DriftNote page={page} drift={detail.drift} keys={keys} />}
      <div className="flex flex-col gap-1.5">
        <ShownLine detail={detail} followHref={followHref} />
        {detail.locked ? (
          <p className="flex items-center gap-2 text-small text-secondary">
            <Lock aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            {t("state.locked")}
          </p>
        ) : null}
        {detail.unwatched ? (
          <p className="flex items-center gap-2 text-small text-secondary">
            <BellOff aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            {t("page.unwatched", { max: WATCHED_AT_MOST })}
          </p>
        ) : null}
      </div>
      <Properties detail={detail} follow={follow} />
      {text === null ? (
        detail.failure === null && failure === null ? (
          <div role="status" aria-label={t("state.readingPage", { name: pageLabelOf(page) })}>
            <SkeletonText lines={4} />
          </div>
        ) : (
          <EmptyState size="section" icon={FileQuestion} title={t("state.neverRead")} />
        )
      ) : (
        <>
          <PageText page={page} text={text} />
          <p className="text-small text-tertiary">
            <ReadAt at={text.readAt} />
          </p>
        </>
      )}
      <Part title={t("page.work")} aside={<ActivityBadge target={target} />}>
        {work.sessions.length === 0 ? (
          <p className="text-body text-tertiary">{t("page.work.none")}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-body">
            {work.sessions.map((session) => (
              <li key={session.id} className="flex min-w-0 items-center gap-2">
                <SessionLink session={session.id} />
                <span className="text-small text-tertiary">
                  <RelativeTime at={session.createdAt} />
                </span>
              </li>
            ))}
          </ul>
        )}
        <TargetLinks target={target} exceptKinds={[PAGE_KIND]} />
      </Part>
      {text === null ? null : (
        <Part
          title={t("page.comments")}
          aside={
            text.comments.length === 0 ? undefined : (
              <span className="text-tertiary">
                {t("page.comments.count", { count: text.comments.length })}
              </span>
            )
          }
        >
          <PageComments comments={text.comments} />
        </Part>
      )}
    </div>
  )
}

/** `Read 3 minutes ago`, true as time passes. */
const ReadAt = ({ at }: { readonly at: number }) => {
  const t = useT(NotionMessages)
  const formatters = useFormatters()
  const now = useNow()
  return (
    <time dateTime={new Date(at).toISOString()} title={formatters.dateTime(at)}>
      {t("page.readAt", { when: formatters.relativeTime(at, Math.max(now, at)) })}
    </time>
  )
}

/** Whether a refusal says the page does not exist, or that I cannot see it. */
const isNotFound = (why: Text) => isTextKey(why) && why.key === "notion.state.notFound"

/** `onRetry`: nothing asks Notion again by itself for a page that is not held. */
const Unread = ({ why, onRetry }: { readonly why: Text; readonly onRetry: () => void }) => {
  const t = useT(NotionMessages)
  return isNotFound(why) ? (
    <EmptyState size="section" icon={FileQuestion} title={t("state.notFound")} />
  ) : (
    <ErrorState
      size="section"
      title={t("state.unreadable")}
      message={<TextView text={why} />}
      onRetry={onRetry}
    />
  )
}

const Loading = () => {
  const t = useT(NotionMessages)
  return (
    <div role="status" aria-label={t("sync.reading")} className="flex flex-col gap-3">
      <SkeletonText lines={4} />
    </div>
  )
}

/** How the opening of a page goes. */
interface Opening {
  /** Notion refused it, `null` once it is open, `undefined` before the answer or when nobody asked. */
  readonly why: Text | null | undefined
  readonly asked: boolean
  /** Opens it, or tries again: my gesture. */
  readonly show: () => void
}

/**
 * Opens the page `id` when I chose it (`chosenAtom`), or by `show`. Being at its address opens
 * nothing: a link found in a text leads there too. What Daive did not hold is watched again once it
 * is open.
 */
const useOpening = (id: string, unread: boolean): Opening => {
  const open = useAtomSet(openPageAtom, { mode: "promiseExit" })
  const watchAgain = useAtomRefresh(pageAtom(id))
  const chosen = useAtomValue(chosenAtom)
  const choose = useAtomSet(chosenAtom)
  const [opened, setOpened] = useState<{
    readonly id: string
    readonly why: Text | null | undefined
  } | null>(null)
  const turn = useRef(0)
  const watched = useRef(0)
  const show = () => {
    const mine = ++turn.current
    setOpened({ id, why: undefined })
    void open({ payload: { id } }).then((exit) => {
      if (mine === turn.current) setOpened({ id, why: failureTextOf(exit) })
    })
  }
  useEffect(() => {
    if (chosen !== id) return
    // Once: going back to this address later is no gesture.
    choose(null)
    show()
  }, [chosen, id])
  const now = opened?.id === id ? opened : null
  const why = now?.why
  useEffect(() => {
    if (why !== null || !unread || watched.current === turn.current) return
    watched.current = turn.current
    watchAgain()
  }, [why, unread, watchAgain])
  return { why, asked: now !== null || chosen === id, show }
}

/** A page Daive does not hold: a button opens it, then how that goes. */
const NotHeld = ({
  result,
  opening,
}: {
  readonly result: AsyncResult.AsyncResult<PageDetail, unknown>
  readonly opening: Opening
}) => {
  const t = useT(NotionMessages)
  const { why, asked, show } = opening
  if (why !== undefined && why !== null) return <Unread why={why} onRetry={show} />
  if (!AsyncResult.isFailure(result) || result.waiting || (asked && why === undefined)) {
    return <Loading />
  }
  if (asked) return <Unread why={causeTextOf(result.cause)} onRetry={show} />
  return (
    <EmptyState
      size="section"
      icon={EyeOff}
      title={t("page.shown.not")}
      primary={
        <Button variant="secondary" icon={Eye} onClick={show}>
          {t("page.shown.again")}
        </Button>
      }
    />
  )
}

/** `o` opens the page in Notion, `t` tells the session what changed under it. */
const PageKeys = ({ detail }: { readonly detail: PageDetail }) => {
  const tell = useTellSession()
  const { page } = detail
  const drifted = detail.drift !== null
  const href = notionHref(page)
  useShortcut(
    {
      id: "notion.openInNotion",
      keys: ["o"],
      scope: "target",
      group: NotionMessages.text("shortcut.group"),
      label: NotionMessages.text("shortcut.open"),
      run: () => openOutside(href),
    },
    [href],
  )
  useShortcut(
    {
      id: "notion.tellSession",
      keys: ["t"],
      scope: "target",
      group: NotionMessages.text("shortcut.group"),
      label: NotionMessages.text("shortcut.tell"),
      run: () => {
        if (drifted) tell(page.id)
      },
    },
    [drifted, page.id],
  )
  return null
}

/** A page outside Daive, in a tab of its own that knows nothing of this one. */
export const openOutside = (href: string): void => {
  window.open(href, "_blank", "noopener,noreferrer")
}

/** A page beside the list: its key and title, its page in Notion, Close, then its body. */
export const PageAside = ({
  id,
  closeHref,
  followHref,
  ready,
}: {
  readonly id: string
  readonly closeHref: string
  /** `Follow` on this page, over it. */
  readonly followHref: string
  readonly ready: NotionReady | null
}) => {
  const t = useT(NotionMessages)
  const titleOf = useTitle()
  const result = useAtomValue(pageAtom(id))
  const opening = useOpening(id, AsyncResult.isFailure(result))
  const { why } = opening
  const detail = AsyncResult.isSuccess(result) ? result.value : null
  const page = detail?.page ?? null
  return (
    <aside
      aria-label={page === null ? t("kind.page") : titleOf(page.title)}
      className="flex min-w-0 flex-col gap-4 rounded-lg border border-subtle bg-surface p-4"
    >
      <header className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {page === null || page.key === null ? null : (
            <span className="font-mono text-small text-tertiary">{page.key}</span>
          )}
          {page === null ? null : (
            <h2 className="flex min-w-0 items-center gap-2 font-medium text-base text-primary">
              <PageIcon icon={page.icon} />
              <span className="min-w-0 break-words">{titleOf(page.title)}</span>
            </h2>
          )}
        </div>
        {page === null ? null : (
          <IconButton
            icon={ExternalLink}
            label={t("page.openInNotion")}
            href={notionHref(page)}
            target="_blank"
          />
        )}
        <IconButton icon={X} label={t("page.close")} href={closeHref} />
      </header>
      {detail !== null ? (
        <>
          <PageKeys detail={detail} />
          {/* Held here, but Notion refused to open it: said, what is held stays. */}
          {why === null || why === undefined || detail.failure !== null ? null : (
            <Banner tone="warning" icon={EyeOff}>
              <TextView text={why} />
            </Banner>
          )}
          <PageBody
            detail={detail}
            ready={ready}
            failure={saidAbove(detail, ready) ? null : detail.failure}
            followHref={followHref}
            keys
          />
        </>
      ) : (
        <NotHeld result={result} opening={opening} />
      )}
    </aside>
  )
}

/**
 * A page beside a session (`targetLooks.detail`): what Daive holds of it. Nothing is shown to
 * Claude because this panel is there: a button does it.
 */
export const PageBeside = ({ target }: TargetDetailProps) => {
  const titleOf = useTitle()
  const { id } = target.ref
  const result = useAtomValue(pageAtom(id))
  const opening = useOpening(id, AsyncResult.isFailure(result))
  const notion = useAtomValue(notionAtom)
  const ready = AsyncResult.isSuccess(notion) && notion.value._tag === "Ready" ? notion.value : null
  if (!AsyncResult.isSuccess(result)) return <NotHeld result={result} opening={opening} />
  const { page, failure } = result.value
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <h2 className="flex min-w-0 items-center gap-2 font-medium text-base text-primary">
        <PageIcon icon={page.icon} />
        <span className="min-w-0 break-words">{titleOf(page.title)}</span>
      </h2>
      <PageBody
        detail={result.value}
        ready={ready}
        // Nothing above says why Notion cannot be read.
        failure={failure ?? ready?.failure ?? null}
        followHref={hrefOf(followRoute(addressOf(id), pageRoute(id)))}
      />
    </div>
  )
}
