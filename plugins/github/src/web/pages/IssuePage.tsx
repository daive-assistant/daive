import { pageField, type TargetRef, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Badge,
  Banner,
  Breadcrumb,
  Button,
  EmptyState,
  IconButton,
  Menu,
  Page,
  Pill,
  RelativeTime,
  Textarea,
  useDocumentTitle,
} from "@daive/sdk/ui"
import {
  ActionsMenu,
  ActivityBadge,
  causeTextOf,
  hrefOf,
  NextStepButton,
  type PageProps,
  type TargetDetailProps,
  usePageContext,
  WhatRanHere,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import {
  ArrowUpRight,
  Ban,
  ChevronDown,
  CircleCheck,
  CircleDot,
  CircleSlash,
  MessageSquare,
  RefreshCw,
} from "lucide-react"
import { useState } from "react"
import { GitHubMessages } from "../../messages.ts"
import { type CloseReason, type IssueDetail, type Linked, PLUGIN_ID } from "../../shared/model.ts"
import { parseRouteParam, referenceOf } from "../../shared/reference.ts"
import { Note } from "../components/Discussions.tsx"
import { ISSUE_STAGE_LOOKS, Labels, STAGE_TEXT } from "../components/looks.tsx"
import {
  Assignees,
  Authored,
  Description,
  Fact,
  Facts,
  LinkedLine,
  LinksPart,
  MilestoneFact,
  MoreOnGitHub,
  Part,
  routeOfLinked,
  WorkspacePart,
} from "../components/Parts.tsx"
import { Reference } from "../components/PullRequestRow.tsx"
import {
  BadRoute,
  LIST_ROUTES,
  NotRead,
  Reading,
  RefreshFailed,
  SETTINGS_HREF,
  UnreadPage,
  useRead,
} from "../components/Read.tsx"
import {
  addIssueCommentAtom,
  freshIssueAtom,
  issueAtom,
  setIssueStateAtom,
} from "../data/detail.ts"
import { issueRefOf, statesAfter } from "../model/issues.ts"
import { shownLabelsOf } from "../model/list.ts"

/**
 * The page of an issue: what Daive holds of it, and the two writes of mine there, closing it (or
 * opening it again) and a comment, each on my own gesture and only while writes are allowed.
 */

/** Open or closed, with why; then its stage, its type, and what Daive does on it. */
const Standing = ({
  detail,
  target,
}: {
  readonly detail: IssueDetail
  readonly target: TargetRef
}) => {
  const t = useT(GitHubMessages)
  const { issue, stage } = detail
  const look = ISSUE_STAGE_LOOKS[stage]
  return (
    <>
      {issue.state === "open" ? (
        <Badge tone="success" icon={CircleDot}>
          {t("badge.open")}
        </Badge>
      ) : (
        <Badge
          tone={issue.reason === "completed" || issue.reason === null ? "working" : "neutral"}
          icon={issue.reason === "completed" || issue.reason === null ? CircleCheck : CircleSlash}
        >
          {issue.reason === null ? t("badge.closed") : t(`reason.${issue.reason}`)}
        </Badge>
      )}
      {stage === "closed" ? null : (
        <span className={`inline-flex items-center gap-1.5 text-body ${STAGE_TEXT[look.tone]}`}>
          <look.icon aria-hidden className="size-4" />
          <span className="text-primary">{t(`issueStage.${stage}`)}</span>
        </span>
      )}
      {issue.type === null ? null : <Pill>{issue.type}</Pill>}
      <ActivityBadge target={target} />
    </>
  )
}

/** Closes it, with why, or opens it again; what GitHub refuses is said under it. */
const StateButton = ({
  detail,
  onWritten,
}: {
  readonly detail: IssueDetail
  readonly onWritten: () => void
}) => {
  const t = useT(GitHubMessages)
  const send = useAtomSet(setIssueStateAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState<Text | null>(null)
  if (!detail.writable) return null
  const { issue } = detail
  const write = async (to: "open" | CloseReason) => {
    setPending(true)
    setRefused(null)
    const exit = await send({ payload: { id: issue.id, to } })
    setPending(false)
    if (Exit.isFailure(exit)) setRefused(causeTextOf(exit.cause))
    else onWritten()
  }
  return (
    <span className="flex flex-col items-end gap-1">
      {issue.state === "closed" ? (
        <Button
          variant="secondary"
          icon={CircleDot}
          pending={pending}
          onClick={() => void write("open")}
        >
          {t("issue.reopen")}
        </Button>
      ) : (
        <Menu
          align="end"
          trigger={
            <Button variant="secondary" icon={CircleCheck} iconEnd={ChevronDown} pending={pending}>
              {t("issue.close")}
            </Button>
          }
          items={statesAfter(issue).map((to) => ({
            key: to,
            label: t(to === "open" ? "issue.reopen" : `issue.close.${to}`),
            icon: to === "completed" ? CircleCheck : CircleSlash,
            onSelect: () => void write(to),
          }))}
        />
      )}
      {refused === null ? null : (
        <span role="alert" className="max-w-72 text-right text-small text-danger">
          <TextView text={refused} />
        </span>
      )}
    </span>
  )
}

/** What I write on it: my own words leave as I typed them. */
const CommentBox = ({
  detail,
  onWritten,
}: {
  readonly detail: IssueDetail
  readonly onWritten: () => void
}) => {
  const t = useT(GitHubMessages)
  const send = useAtomSet(addIssueCommentAtom, { mode: "promiseExit" })
  const [body, setBody] = useState("")
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState<Text | null>(null)
  if (!detail.writable) {
    return (
      <p className="text-small text-tertiary">
        {t("issue.readOnly")}{" "}
        <a href={SETTINGS_HREF} className="text-accent underline">
          {t("list.notConfigured.action")}
        </a>
      </p>
    )
  }
  const post = async () => {
    if (pending || body.trim() === "") return
    setPending(true)
    setRefused(null)
    const exit = await send({ payload: { id: detail.issue.id, text: body } })
    setPending(false)
    if (Exit.isFailure(exit)) {
      // My words stay: nothing of them is lost, and nothing is sent again by itself.
      setRefused(causeTextOf(exit.cause))
      return
    }
    setBody("")
    onWritten()
  }
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        aria-label={t("comment.placeholder")}
        placeholder={t("comment.placeholder")}
        autosize={{ minRows: 3, maxRows: 14 }}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
          event.preventDefault()
          void post()
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        {refused === null ? (
          <span className="text-small text-tertiary">{t("comment.leaves")}</span>
        ) : (
          <span role="alert" className="text-small text-danger">
            <TextView text={refused} />
          </span>
        )}
        <Button
          variant="primary"
          onClick={() => void post()}
          disabled={body.trim() === ""}
          pending={pending}
        >
          {t("comment.post")}
        </Button>
      </div>
    </div>
  )
}

/** Its last comments, how many came before them, and mine to write. */
const Comments = ({
  detail,
  onWritten,
}: {
  readonly detail: IssueDetail
  readonly onWritten: () => void
}) => {
  const t = useT(GitHubMessages)
  const { comments, earlierComments, issue } = detail
  return (
    <section className="flex flex-col gap-3" aria-labelledby="issue-comments">
      <h2 id="issue-comments" className="flex items-baseline gap-2 text-heading text-primary">
        {t("field.comments")}
        <span className="text-small font-normal text-tertiary">{issue.commentsCount}</span>
      </h2>
      {earlierComments === 0 ? null : (
        <MoreOnGitHub text={t("issue.earlier", { count: earlierComments })} url={issue.url} />
      )}
      {comments === null ? (
        <Banner tone="waiting" variant="inline">
          {t("issue.commentsNotRead")}
        </Banner>
      ) : comments.length === 0 ? (
        <EmptyState size="inline" icon={MessageSquare} title={t("page.noDiscussions")} />
      ) : (
        <div className="divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised">
          {comments.map((note) => (
            <Note key={note.id} note={note} reply={false} />
          ))}
        </div>
      )}
      <CommentBox detail={detail} onWritten={onWritten} />
    </section>
  )
}

/** Issues or pull requests it names, each leading to its page in Daive. */
const Named = ({
  title,
  linked,
  kind,
}: {
  readonly title: string
  readonly linked: ReadonlyArray<Linked>
  readonly kind: "issue" | "pr"
}) =>
  linked.length === 0 ? null : (
    <Part title={title}>
      <ul className="flex flex-col gap-1.5 text-body">
        {linked.map((one) => (
          <li key={one.id} className="min-w-0">
            <LinkedLine linked={one} route={routeOfLinked(one, kind)} />
          </li>
        ))}
      </ul>
    </Part>
  )

const Aside = ({ detail }: { readonly detail: IssueDetail }) => {
  const t = useT(GitHubMessages)
  const { issue } = detail
  const target = issueRefOf(issue)
  return (
    <aside className="flex w-full shrink-0 flex-col gap-7 @[1000px]:w-[320px] @[1200px]:w-[340px]">
      <Assignees people={issue.assignees} />
      <Named title={t("issue.closedBy")} linked={issue.closedBy} kind="pr" />
      <Named title={t("field.blockedBy")} linked={issue.blockedBy} kind="issue" />
      <Named
        title={t("field.parent")}
        linked={issue.parent === null ? [] : [issue.parent]}
        kind="issue"
      />
      <WorkspacePart choice={detail.workspace} />
      <LinksPart target={target} />
      <WhatRanHere target={target} />
      <Part title={t("aside.details")}>
        <Facts>
          <Fact label={t("field.repository")}>
            <span className="break-all">{issue.repository}</span>
          </Fact>
          <MilestoneFact milestone={issue.milestone} />
          {issue.subIssues.total === 0 ? null : (
            <Fact label={t("issue.subIssues")}>
              {t("issue.subIssuesDone", {
                done: issue.subIssues.completed,
                all: issue.subIssues.total,
              })}
            </Fact>
          )}
          {issue.closedAt === null ? null : (
            <Fact label={t("badge.closed")}>
              <RelativeTime at={Date.parse(issue.closedAt)} />
            </Fact>
          )}
        </Facts>
      </Part>
    </aside>
  )
}

const Body = ({
  detail,
  onWritten,
}: {
  readonly detail: IssueDetail
  readonly onWritten: () => void
}) => {
  const t = useT(GitHubMessages)
  const { issue } = detail
  const waits = issue.blockedBy.filter((one) => one.open).map((one) => one.reference)
  return (
    <>
      {issue.state === "closed" || waits.length === 0 ? null : (
        <Banner tone="waiting" icon={Ban}>
          {t("issue.waitsFor", { names: waits.join(", ") })}
        </Banner>
      )}
      <div className="flex flex-col gap-10 @[1000px]:flex-row @[1000px]:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-10">
          <Description
            source={detail.description}
            cut={detail.descriptionCut}
            repository={issue.repository}
            url={issue.url}
          />
          <Comments detail={detail} onWritten={onWritten} />
        </div>
        <Aside detail={detail} />
      </div>
    </>
  )
}

/** What Daive holds of an issue; a write of mine reads it again, as the server now has it. */
const useIssue = (reference: string) => {
  const read = useRead(reference, issueAtom(reference), freshIssueAtom(reference))
  return { ...read, onWritten: useAtomRefresh(issueAtom(reference)) }
}

const IssueView = ({ reference }: { readonly reference: string }) => {
  const t = useT(GitHubMessages)
  const { detail, failure, freshFailure, refreshing, refresh, retry, onWritten } =
    useIssue(reference)
  useDocumentTitle(detail === null ? reference : `${reference} · ${detail.issue.title}`)
  if (detail === null) {
    return <UnreadPage subject="issue" reference={reference} failure={failure} onRetry={retry} />
  }
  const { issue } = detail
  const target = issueRefOf(issue)
  return (
    <Page>
      <header className="flex flex-col gap-3">
        <Breadcrumb steps={[{ label: t("issue.back"), href: hrefOf(LIST_ROUTES.issue) }]} />
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <Reference repository={issue.repository} number={issue.number} size="md" />
              <Standing detail={detail} target={target} />
            </div>
            <h1 className="text-display text-primary">{issue.title}</h1>
            <Authored
              author={issue.author}
              createdAt={issue.createdAt}
              updatedAt={issue.updatedAt}
            />
            <Labels {...shownLabelsOf(issue.labels, 8)} size="md" />
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <div className="flex flex-wrap items-start justify-end gap-2">
              <IconButton
                variant="secondary"
                icon={RefreshCw}
                label={t("page.refresh")}
                onClick={refresh}
                pending={refreshing}
              />
              <Button
                variant="secondary"
                iconEnd={ArrowUpRight}
                href={issue.url}
                target="_blank"
                rel="noreferrer noopener"
              >
                {t("page.openOnGitHub")}
              </Button>
              <StateButton detail={detail} onWritten={onWritten} />
              <NextStepButton target={target} />
              <ActionsMenu targets={[target]} align="end" variant="outline" />
            </div>
            <span className="text-small text-tertiary">
              {t("page.readAt")} <RelativeTime at={detail.readAt} />
            </span>
          </div>
        </div>
      </header>
      <RefreshFailed failure={freshFailure} />
      <Body detail={detail} onWritten={onWritten} />
    </Page>
  )
}

/** An issue beside a session that works on it: the core draws the bar above, the plugin the body. */
export const IssueBeside = ({ target }: TargetDetailProps) => {
  const reference = target.label
  const { detail, failure, freshFailure, retry, onWritten } = useIssue(reference)
  if (detail === null) {
    return failure === null ? (
      <Reading />
    ) : (
      <NotRead subject="issue" reference={reference} failure={failure} onRetry={retry} />
    )
  }
  const { issue } = detail
  return (
    <div className="flex flex-col gap-6 @container">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <Standing detail={detail} target={target.ref} />
        </div>
        <Authored author={issue.author} createdAt={issue.createdAt} updatedAt={issue.updatedAt} />
        <Labels {...shownLabelsOf(issue.labels, 8)} size="md" />
        <div className="flex flex-wrap items-start gap-2">
          <NextStepButton target={target.ref} />
          <ActionsMenu targets={[target.ref]} variant="outline" />
          <StateButton detail={detail} onWritten={onWritten} />
        </div>
      </header>
      <RefreshFailed failure={freshFailure} />
      <Body detail={detail} onWritten={onWritten} />
    </div>
  )
}

/** `/p/github/issue/<owner>/<repo>/<n>`: the page of one issue. */
export const IssuePage = ({ params }: PageProps) => {
  const route = parseRouteParam(params["*"] ?? "")
  const reference = route === null ? null : referenceOf(route.ref)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("issue"), issue: pageField.reference(reference) },
  })
  return reference === null ? (
    <BadRoute subject="issue" />
  ) : (
    <IssueView key={reference} reference={reference} />
  )
}
