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
  UserRound,
  X,
} from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { NotionMessages } from "../../messages.ts"
import {
  type FollowState,
  type NotionReady,
  PAGE_KIND,
  type PageDetail,
  pageLabelOf,
  type ReadFailure,
  WATCHED_AT_MOST,
} from "../../shared/index.ts"
import { notionAtom, openPageAtom, pageAtom } from "../data/notion.ts"
import { notionHref, otherValuesOf } from "../model/page.ts"
import { DriftNote, useTellSession } from "./DriftNote.tsx"
import { PageIcon, StatusLabel, useMoment, useTitle, useValueWords } from "./looks.tsx"
import { FailureNotice } from "./Notices.tsx"
import { PageComments, PageText } from "./PageText.tsx"

/**
 * A page of Notion: beside the list (`/page/:id`, the same frame as the list), alone when the
 * window is narrow, and beside a session (`targetLooks.detail`). What Daive holds shows at once,
 * offline too; it is read again while it is on screen. Only the first of the two opens it, since
 * opening a page shows it to Claude: beside a session, that takes a button.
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

/** Whether Claude may read it without asking, until when, and the gesture that shows it. */
const ShownLine = ({ detail }: { readonly detail: PageDetail }) => {
  const t = useT(NotionMessages)
  const host = useHost()
  const open = useAtomSet(openPageAtom, { mode: "promiseExit" })
  const { shown } = detail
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
      </p>
    )
  }
  return (
    <p className="flex items-center gap-2 text-small text-secondary">
      <Eye aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      <span>
        {shown._tag === "Followed"
          ? t("page.shown.followed")
          : shown.until === null
            ? t("page.shown.working")
            : t("page.shown.opened", { at: shown.until })}
      </span>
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

/** The body of a page: what changed, its properties, its text, what Daive does on it, comments. */
const PageBody = ({
  detail,
  ready,
}: {
  readonly detail: PageDetail
  readonly ready: NotionReady | null
}) => {
  const t = useT(NotionMessages)
  const { page, text, shown, work } = detail
  const target = { kind: PAGE_KIND, id: page.id }
  const follow =
    shown?._tag === "Followed"
      ? (ready?.followed.find((one) => one.follow.id === shown.follow) ?? null)
      : null
  // Said once above the list already, unless it says when this page was read.
  const failure: ReadFailure | null =
    detail.failure !== null &&
    detail.failure.kind !== "unreachable" &&
    detail.failure.kind === ready?.failure?.kind
      ? null
      : detail.failure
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
      {detail.drift === null ? null : <DriftNote page={page} drift={detail.drift} />}
      <div className="flex flex-col gap-1.5">
        <ShownLine detail={detail} />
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
        detail.failure === null ? (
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

const Unread = ({ why }: { readonly why: Text }) => {
  const t = useT(NotionMessages)
  return isNotFound(why) ? (
    <EmptyState size="section" icon={FileQuestion} title={t("state.notFound")} />
  ) : (
    <ErrorState size="section" title={t("state.unreadable")} message={<TextView text={why} />} />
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

/**
 * Opens `id`, once per page I go to: my gesture. `why`: Notion refused it, `null` once it is open,
 * `undefined` while it is asked. What Daive did not hold is watched again once it is open.
 */
const useOpening = (id: string, unread: boolean): Text | null | undefined => {
  const open = useAtomSet(openPageAtom, { mode: "promiseExit" })
  const watchAgain = useAtomRefresh(pageAtom(id))
  const [opened, setOpened] = useState<{ readonly id: string; readonly why: Text | null } | null>(
    null,
  )
  const again = useRef<string | null>(null)
  useEffect(() => {
    let left = false
    again.current = null
    void open({ payload: { id } }).then((exit) => {
      if (!left) setOpened({ id, why: failureTextOf(exit) })
    })
    return () => {
      left = true
    }
  }, [id, open])
  const why = opened?.id === id ? opened.why : undefined
  useEffect(() => {
    if (why !== null || !unread || again.current === id) return
    again.current = id
    watchAgain()
  }, [why, unread, id, watchAgain])
  return why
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
  ready,
}: {
  readonly id: string
  readonly closeHref: string
  readonly ready: NotionReady | null
}) => {
  const t = useT(NotionMessages)
  const titleOf = useTitle()
  const result = useAtomValue(pageAtom(id))
  const why = useOpening(id, AsyncResult.isFailure(result))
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
          <PageBody detail={detail} ready={ready} />
        </>
      ) : why !== undefined && why !== null ? (
        <Unread why={why} />
      ) : AsyncResult.isFailure(result) && why === null && !result.waiting ? (
        <Unread why={causeTextOf(result.cause)} />
      ) : (
        <Loading />
      )}
    </aside>
  )
}

/**
 * A page beside a session (`targetLooks.detail`): what Daive holds of it. Nothing is shown to
 * Claude because this panel is there: a button does it.
 */
export const PageBeside = ({ target }: TargetDetailProps) => {
  const t = useT(NotionMessages)
  const titleOf = useTitle()
  const result = useAtomValue(pageAtom(target.ref.id))
  const watchAgain = useAtomRefresh(pageAtom(target.ref.id))
  const open = useAtomSet(openPageAtom, { mode: "promiseExit" })
  const [refused, setRefused] = useState<Text | null>(null)
  const notion = useAtomValue(notionAtom)
  const ready = AsyncResult.isSuccess(notion) && notion.value._tag === "Ready" ? notion.value : null
  if (AsyncResult.isSuccess(result)) {
    const { page } = result.value
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <h2 className="flex min-w-0 items-center gap-2 font-medium text-base text-primary">
          <PageIcon icon={page.icon} />
          <span className="min-w-0 break-words">{titleOf(page.title)}</span>
        </h2>
        <PageBody detail={result.value} ready={ready} />
      </div>
    )
  }
  if (!AsyncResult.isFailure(result)) return <Loading />
  if (refused !== null) return <Unread why={refused} />
  return (
    <EmptyState
      size="section"
      icon={EyeOff}
      title={t("page.shown.not")}
      primary={
        <Button
          variant="secondary"
          icon={Eye}
          onClick={() =>
            void open({ payload: { id: target.ref.id } }).then((exit) => {
              const why = failureTextOf(exit)
              if (why === null) watchAgain()
              else setRefused(why)
            })
          }
        >
          {t("page.shown.again")}
        </Button>
      }
    />
  )
}
