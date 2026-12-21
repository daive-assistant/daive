import { isTextKey, type Text } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Avatar,
  Banner,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  RelativeTime,
  SkeletonText,
  TONE_DOT_TEXT,
} from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import {
  ActivityBadge,
  causeTextOf,
  hrefOf,
  SessionLink,
  type TargetDetailProps,
  TargetLinks,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Ban, CircleHelp, ExternalLink, Link2, Play, X } from "lucide-react"
import type { ReactNode } from "react"
import { LinearMessages } from "../../messages.ts"
import {
  ISSUE_KIND,
  type IssueDetail,
  isOpen,
  issueRoute,
  type SubIssue,
} from "../../shared/index.ts"
import { DriftNote } from "../components/DriftNote.tsx"
import { FolderChange, FolderRow } from "../components/FolderRow.tsx"
import { Labels, Priority, STATE_LOOKS, StateLabel } from "../components/looks.tsx"
import { useStart } from "../components/StartToast.tsx"
import { issueAtom } from "../data/linear.ts"
import { doneOf, imagesAsLinks } from "../model/issue.ts"

/**
 * The page of an issue: beside the list (`/issue/:key`, the same frame as the list), alone when
 * the window is narrow, and beside a session (`targetLooks.detail`). The description is the
 * copy's: it shows at once, offline too. The comments are read when it opens, then every minute;
 * offline, it says they were not read.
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
  <section className="flex flex-col gap-2">
    <h3 className="flex items-center gap-2 font-medium text-small text-tertiary uppercase tracking-wide">
      <span>{title}</span>
      {aside === undefined ? null : <span className="normal-case tracking-normal">{aside}</span>}
    </h3>
    {children}
  </section>
)

/** A sub-issue: its state's shape, its key, its title when the copy holds it. */
const SubIssueLine = ({ one }: { readonly one: SubIssue }) => {
  const t = useT(LinearMessages)
  const Icon = one.state === null ? CircleHelp : STATE_LOOKS[one.state.type].icon
  const tone = one.state === null ? "neutral" : STATE_LOOKS[one.state.type].tone
  return (
    <li className="flex min-w-0 items-center gap-2 text-sm">
      <Icon className={`size-3.5 shrink-0 ${TONE_DOT_TEXT[tone]}`} aria-hidden />
      <a href={hrefOf(issueRoute(one.key))} className="font-mono text-secondary hover:text-primary">
        {one.key}
      </a>
      {one.title === null ? (
        <span className="text-tertiary">{t("issue.subIssue.elsewhere")}</span>
      ) : (
        <span className="min-w-0 truncate text-primary">{one.title}</span>
      )}
      {one.state === null ? null : <span className="sr-only">{one.state.name}</span>}
    </li>
  )
}

/** The comments: as Linear last gave them, and why they were not read now. */
const Comments = ({ detail }: { readonly detail: IssueDetail }) => {
  const t = useT(LinearMessages)
  const said = detail.comments
  return (
    <Part
      title={t("issue.comments")}
      aside={
        detail.commentsAt === null ? undefined : (
          <span className="text-tertiary text-xs">
            <RelativeTime at={detail.commentsAt} />
          </span>
        )
      }
    >
      {detail.commentsFailed === null ? null : (
        <Banner tone="waiting">
          <TextView text={detail.commentsFailed} />
        </Banner>
      )}
      {said === null ? (
        detail.commentsFailed === null ? (
          <div role="status" aria-label={t("issue.comments.reading")}>
            <SkeletonText lines={2} />
          </div>
        ) : null
      ) : said.length === 0 ? (
        <p className="text-sm text-tertiary">{t("issue.comments.none")}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {said.map((comment) => (
            <li key={comment.id} className="flex gap-2">
              <Avatar name={comment.author === "" ? "?" : comment.author} size="sm" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="flex flex-wrap items-center gap-x-2 text-small text-secondary">
                  <span className="font-medium text-primary">{comment.author}</span>
                  {comment.by === "person" ? null : (
                    <Chip>
                      {comment.by === "outside"
                        ? t("issue.comment.outside")
                        : t("issue.comment.bot")}
                    </Chip>
                  )}
                  <RelativeTime at={Date.parse(comment.createdAt)} />
                </p>
                <Markdown
                  variant="compact"
                  source={imagesAsLinks(comment.body, t("issue.image"), comment.url)}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
    </Part>
  )
}

/** `Start`: the core's isolated session on the issue, from the launch dialog; open issues only. */
const StartButton = ({ issue }: { readonly issue: IssueDetail["item"]["issue"] }) => {
  const t = useT(LinearMessages)
  const start = useStart()
  if (!isOpen(issue)) return null
  return (
    <Button size="sm" icon={Play} className="ml-auto" onClick={() => start(issue)}>
      {t("start.label")}
    </Button>
  )
}

/** The body of an issue's page: its properties, description, sub-issues, folder and comments. */
export const IssueBody = ({ detail }: { readonly detail: IssueDetail }) => {
  const t = useT(LinearMessages)
  const { issue, blockedBy } = detail.item
  const done = doneOf(detail.subIssues)
  return (
    <div className="flex flex-col gap-5">
      {detail.item.drift === null ? null : <DriftNote issue={issue} drift={detail.item.drift} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <StateLabel state={issue.state} />
        <Priority priority={issue.priority} />
        <span className="inline-flex items-center gap-1.5 text-secondary">
          {issue.assignee === null ? (
            t("issue.nobody")
          ) : (
            <>
              <Avatar name={issue.assignee.name} size="sm" labelled={false} />
              {issue.assignee.name}
            </>
          )}
        </span>
        {issue.cycle === null ? null : (
          <span className="text-secondary">{t("issue.cycle", { number: issue.cycle.number })}</span>
        )}
        {issue.project === null ? null : (
          <span className="text-secondary">{issue.project.name}</span>
        )}
        <Labels labels={issue.labels} />
        <StartButton issue={issue} />
      </div>
      {detail.startsFrom !== null ? (
        <Banner tone="waiting" icon={Ban}>
          {detail.startsFrom.branch === null
            ? t("issue.startsFromDefault", {
                key: detail.startsFrom.blocker,
                state: detail.startsFrom.state ?? "",
              })
            : t("issue.startsFrom", {
                key: detail.startsFrom.blocker,
                state: detail.startsFrom.state ?? "",
                branch: detail.startsFrom.branch,
              })}
        </Banner>
      ) : blockedBy.length === 0 ? null : (
        <Banner tone="waiting" icon={Ban}>
          {t("issue.blockedBy", { keys: blockedBy.join(", ") })}
        </Banner>
      )}
      {issue.parent === null ? null : (
        <p className="flex items-center gap-1.5 text-sm text-secondary">
          <Link2 className="size-3.5 text-tertiary" aria-hidden />
          <a href={hrefOf(issueRoute(issue.parent.key))} className="hover:text-primary">
            {t("issue.parent", { key: issue.parent.key })}
          </a>
        </p>
      )}
      <Part title={t("issue.description")}>
        {issue.description.trim() === "" ? (
          <p className="text-sm text-tertiary">{t("issue.noDescription")}</p>
        ) : (
          <Markdown
            variant="compact"
            source={imagesAsLinks(issue.description, t("issue.image"), issue.url)}
          />
        )}
      </Part>
      {detail.subIssues.length === 0 ? null : (
        <Part
          title={t("issue.subIssues")}
          aside={
            <span className="text-tertiary text-xs">
              {t("issue.subIssues.done", { done, all: detail.subIssues.length })}
            </span>
          }
        >
          <ul className="flex flex-col gap-1">
            {detail.subIssues.map((one) => (
              <SubIssueLine key={one.id} one={one} />
            ))}
          </ul>
        </Part>
      )}
      {detail.item.work.sessions.length === 0 && detail.item.work.ends.length === 0 ? null : (
        <Part
          title={t("work.sessions")}
          aside={<ActivityBadge target={{ kind: ISSUE_KIND, id: issue.id }} />}
        >
          <ul className="flex flex-col gap-1 text-sm">
            {detail.item.work.sessions.map((one) => (
              <li key={one.id}>
                <SessionLink session={one.id} />
              </li>
            ))}
          </ul>
          <TargetLinks target={{ kind: ISSUE_KIND, id: issue.id }} exceptKinds={[ISSUE_KIND]} />
        </Part>
      )}
      <Part title={t("issue.folder")} aside={<FolderChange detail={detail} />}>
        <FolderRow detail={detail} />
      </Part>
      <Comments detail={detail} />
    </div>
  )
}

/** Whether a refusal says the issue does not exist (or the key cannot see it). */
const isNotFound = (text: Text) => isTextKey(text) && text.key === "linear.issue.notFound"

/** An issue read by its key, with its loading, failure and not found states. */
const IssueContent = ({
  issueKey,
  children,
}: {
  readonly issueKey: string
  readonly children: (detail: IssueDetail) => ReactNode
}) => {
  const t = useT(LinearMessages)
  const result = useAtomValue(issueAtom(issueKey))
  if (AsyncResult.isSuccess(result)) return children(result.value)
  if (AsyncResult.isFailure(result)) {
    const why = causeTextOf(result.cause)
    return isNotFound(why) ? (
      <EmptyState size="section" title={<TextView text={why} />} />
    ) : (
      <ErrorState size="section" title={t("issue.unreadable")} message={<TextView text={why} />} />
    )
  }
  return (
    <div className="flex flex-col gap-3" aria-busy>
      <SkeletonText lines={4} />
    </div>
  )
}

/**
 * An issue beside the list: its key and title, its page in Linear, Close (back to the list, its
 * filter kept), then its body.
 */
export const IssuePanel = ({
  issueKey,
  closeHref,
}: {
  readonly issueKey: string
  readonly closeHref: string
}) => {
  const t = useT(LinearMessages)
  const text = useText()
  const result = useAtomValue(issueAtom(issueKey))
  const issue = AsyncResult.isSuccess(result) ? result.value.item.issue : null
  return (
    <aside
      aria-label={issue === null ? issueKey : `${issue.key} ${issue.title}`}
      className="flex min-w-0 flex-col gap-4 rounded-lg border border-subtle bg-surface p-4"
    >
      <header className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-mono text-small text-tertiary">{issue?.key ?? issueKey}</span>
          {issue === null ? null : (
            <h2 className="font-medium text-base text-primary">{issue.title}</h2>
          )}
        </div>
        {issue === null ? null : (
          <IconButton
            icon={ExternalLink}
            label={t("issue.openInLinear")}
            href={issue.url}
            target="_blank"
          />
        )}
        <IconButton icon={X} label={text(LinearMessages.text("issue.close"))} href={closeHref} />
      </header>
      <IssueContent issueKey={issueKey}>{(detail) => <IssueBody detail={detail} />}</IssueContent>
    </aside>
  )
}

/** An issue beside a session: the core draws the bar above, the plugin the body. */
export const IssueBeside = ({ target }: TargetDetailProps) => (
  <IssueContent issueKey={target.label}>{(detail) => <IssueBody detail={detail} />}</IssueContent>
)
