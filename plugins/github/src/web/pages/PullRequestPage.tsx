import { pageField, type TargetRef } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  Badge,
  Breadcrumb,
  Button,
  CopyButton,
  CopyChip,
  IconButton,
  Page,
  Pill,
  RelativeTime,
  Tabs,
  useDocumentTitle,
} from "@daive/sdk/ui"
import {
  ActionsMenu,
  ActivityBadge,
  hrefOf,
  NextStepButton,
  type PageProps,
  type TargetDetailProps,
  usePageContext,
  WhatRanHere,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowRight,
  ArrowUpRight,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequestArrow,
  GitPullRequestClosed,
  MessageSquare,
  MessagesSquare,
  RefreshCw,
} from "lucide-react"
import { useState } from "react"
import { GitHubMessages } from "../../messages.ts"
import {
  PLUGIN_ID,
  type PullRequest,
  type PullRequestDetail,
  type StageId,
} from "../../shared/model.ts"
import { parseRouteParam, referenceOf } from "../../shared/reference.ts"
import { ChecksTab } from "../components/Checks.tsx"
import { CommitsTab } from "../components/Commits.tsx"
import { Discussions } from "../components/Discussions.tsx"
import {
  checksShapeOf,
  checksToneClassOf,
  Labels,
  STAGE_LOOKS,
  STAGE_TEXT,
} from "../components/looks.tsx"
import {
  Assignees,
  Authored,
  Description,
  Fact,
  Facts,
  LinksPart,
  MilestoneFact,
  Part,
  WorkspacePart,
} from "../components/Parts.tsx"
import { DiffSize, Reference } from "../components/PullRequestRow.tsx"
import {
  BadRoute,
  LIST_ROUTES,
  NotRead,
  Reading,
  RefreshFailed,
  UnreadPage,
  useRead,
} from "../components/Read.tsx"
import { ReadyPanel, ReadySummary } from "../components/ReadyPanel.tsx"
import { ThreadsDialog } from "../components/Threads.tsx"
import { commitsAtom, freshPullRequestAtom, pullRequestAtom } from "../data/detail.ts"
import {
  DETAIL_TABS,
  type DetailTab,
  detailRouteOf,
  detailTabOf,
  discussionCountsOf,
  lifecycleToneOf,
} from "../model/detail.ts"
import { shownLabelsOf, targetRefOf } from "../model/list.ts"

const STATE_ICONS = {
  open: GitPullRequestArrow,
  merged: GitMerge,
  closed: GitPullRequestClosed,
} as const

/** Where it stands in its life, its icon and its words: never told by color alone. */
const StageMark = ({ stage }: { readonly stage: StageId }) => {
  const t = useT(GitHubMessages)
  const look = STAGE_LOOKS[stage]
  return (
    <span className={`inline-flex items-center gap-1.5 text-body ${STAGE_TEXT[look.tone]}`}>
      <look.icon aria-hidden className="size-4" />
      <span className="text-primary">{t(`stage.${stage}`)}</span>
    </span>
  )
}

/** Its state, its stage, what it is (a draft, from a fork) and what Daive does on it. */
const Standing = ({
  detail,
  target,
}: {
  readonly detail: PullRequestDetail
  readonly target: TargetRef
}) => {
  const t = useT(GitHubMessages)
  const pr = detail.pullRequest
  return (
    <>
      <Badge tone={lifecycleToneOf(pr.state)} icon={STATE_ICONS[pr.state]}>
        {t(`badge.${pr.state}`)}
      </Badge>
      {pr.state === "open" && detail.stage !== "draft" ? <StageMark stage={detail.stage} /> : null}
      {pr.draft ? <Pill>{t("badge.draft")}</Pill> : null}
      {pr.fromFork ? <Pill>{t("badge.fork")}</Pill> : null}
      <ActivityBadge target={target} />
    </>
  )
}

/** Its branches, each to copy, and that a fork's is only read. */
const Branches = ({ pullRequest: pr }: { readonly pullRequest: PullRequest }) => {
  const t = useT(GitHubMessages)
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <GitBranch aria-hidden className="size-3.5 text-tertiary" />
        <CopyChip value={pr.sourceBranch} label={t("page.copyBranch")} />
        <ArrowRight aria-hidden className="size-3.5 text-tertiary" />
        <CopyChip value={pr.targetBranch} label={t("page.copyBranch")} />
      </div>
      {pr.fromFork ? <p className="text-small text-secondary">{t("fork.readOnly")}</p> : null}
    </>
  )
}

/** Its header: the way back; reference, state, stage, pills; title; author; branches; labels. */
const Header = ({
  detail,
  reference,
  onRefresh,
  refreshing,
}: {
  readonly detail: PullRequestDetail
  readonly reference: string
  readonly onRefresh: () => void
  readonly refreshing: boolean
}) => {
  const t = useT(GitHubMessages)
  const pr = detail.pullRequest
  const target = targetRefOf(pr)
  useDocumentTitle(`${reference} · ${pr.title}`)
  return (
    <header className="flex flex-col gap-3">
      <Breadcrumb
        steps={[{ label: t("pullRequest.back"), href: hrefOf(LIST_ROUTES.pullRequest) }]}
      />
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Reference repository={pr.repository} number={pr.number} size="md" />
            <Standing detail={detail} target={target} />
          </div>
          <h1 className="text-display text-primary">{pr.title}</h1>
          <Authored author={pr.extras.author} createdAt={pr.createdAt} updatedAt={pr.updatedAt} />
          <Branches pullRequest={pr} />
          <Labels {...shownLabelsOf(pr.extras.labels, 8)} size="md" />
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* An icon: the header keeps its room for the title's line. */}
            <IconButton
              variant="secondary"
              icon={RefreshCw}
              label={t("page.refresh")}
              onClick={onRefresh}
              pending={refreshing}
            />
            <Button
              variant="secondary"
              iconEnd={ArrowUpRight}
              href={pr.url}
              target="_blank"
              rel="noreferrer noopener"
            >
              {t("page.openOnGitHub")}
            </Button>
            <NextStepButton target={target} />
            <ActionsMenu targets={[target]} align="end" variant="outline" />
          </div>
          <span className="text-small text-tertiary">
            {t("page.readAt")} <RelativeTime at={detail.readAt} />
          </span>
        </div>
      </div>
    </header>
  )
}

/** The aside of the overview: assignees, its workspace, its links, what ran on it, details. */
const Aside = ({ detail }: { readonly detail: PullRequestDetail }) => {
  const t = useT(GitHubMessages)
  const { pullRequest: pr, facts } = detail
  const target = targetRefOf(pr)
  return (
    <aside className="flex w-full shrink-0 flex-col gap-7 @[1000px]:w-[320px] @[1200px]:w-[340px]">
      <Assignees people={pr.extras.assignees} />
      <WorkspacePart choice={detail.workspace} />
      <LinksPart target={target} />
      <WhatRanHere target={target} />
      <Part title={t("aside.details")}>
        <Facts>
          <Fact label={t("field.repository")}>
            <span className="break-all">{pr.repository}</span>
          </Fact>
          <MilestoneFact milestone={facts.milestone} />
          <Fact label={t("aside.changes")}>
            <span className="flex flex-wrap items-center gap-x-2">
              {t("list.files", { count: pr.extras.changesCount })}
              <DiffSize stats={pr.extras.diffStats} />
            </span>
          </Fact>
          <Fact label={t("field.comments")}>{pr.extras.commentsCount}</Fact>
          <Fact label={t("field.sha")}>
            <span className="inline-flex items-center gap-1 font-mono text-mono-sm">
              {pr.headSha.slice(0, 8)}
              <CopyButton value={pr.headSha} label={t("aside.copySha")} size="sm" />
            </span>
          </Fact>
        </Facts>
      </Part>
    </aside>
  )
}

/** The overview: description and discussions, the aside beside them. */
const Overview = ({ detail }: { readonly detail: PullRequestDetail }) => {
  const pr = detail.pullRequest
  return (
    <div className="flex flex-col gap-10 @[1000px]:flex-row @[1000px]:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-10">
        <Description
          source={detail.description}
          cut={detail.descriptionCut}
          repository={pr.repository}
          url={pr.url}
        />
        <Discussions
          key={pr.id}
          discussions={detail.discussions}
          cut={detail.discussionsCut}
          url={pr.url}
        />
      </div>
      <Aside detail={detail} />
    </div>
  )
}

/**
 * Its tabs: the unresolved threads in amber on the overview, the commits counted with the diff's
 * size, the checks' icon in its tone.
 */
const PageTabs = ({
  detail,
  tab,
}: {
  readonly detail: PullRequestDetail
  readonly tab: DetailTab
}) => {
  const t = useT(GitHubMessages)
  const pr = detail.pullRequest
  const unresolved = discussionCountsOf(detail.discussions).unresolved
  const looks = {
    overview: {
      icon: MessagesSquare,
      badge:
        unresolved === 0 ? undefined : (
          <span
            title={t("list.threads", { count: unresolved })}
            className="inline-flex h-5 items-center gap-1 rounded-md bg-waiting-soft px-1.5 text-small font-medium text-waiting ring-1 ring-waiting-line ring-inset"
          >
            <MessageSquare aria-hidden className="size-3" />
            <span aria-hidden>{unresolved}</span>
            <span className="sr-only">{t("list.threads", { count: unresolved })}</span>
          </span>
        ),
    },
    commits: {
      icon: GitCommitHorizontal,
      count: pr.commits,
      badge: (
        <span className="text-small font-normal">
          <DiffSize stats={pr.extras.diffStats} />
        </span>
      ),
    },
    checks: { icon: checksShapeOf(pr.checks), iconClassName: checksToneClassOf(pr.checks) },
  }
  return (
    <Tabs
      value={tab}
      aria-label={t("page.tabs")}
      items={DETAIL_TABS.map((one) => ({
        value: one,
        label: t(`page.tab.${one}`),
        ...looks[one],
        href: hrefOf(detailRouteOf(pr, one)),
      }))}
    />
  )
}

/** What Daive holds of a pull request, its commits read again with it. */
const usePullRequest = (reference: string) => {
  const read = useRead(reference, pullRequestAtom(reference), freshPullRequestAtom(reference))
  const commits = commitsAtom(reference)
  const refreshCommits = useAtomRefresh(commits)
  const opened = !AsyncResult.isInitial(useAtomValue(commits))
  return {
    ...read,
    refresh: () => {
      read.refresh()
      if (opened) refreshCommits()
    },
  }
}

/**
 * One pull request: what Daive holds of it, read again as its data sources read, or from GitHub
 * at once with Refresh. It is merged, approved and answered on GitHub; Daive's actions on it are
 * launched from its header, and what ran on it is listed beside it.
 */
const PullRequestView = ({
  reference,
  tab,
}: {
  readonly reference: string
  readonly tab: DetailTab
}) => {
  const { detail, failure, freshFailure, refreshing, refresh, retry } = usePullRequest(reference)
  const [threads, setThreads] = useState(false)
  if (detail === null) {
    return (
      <UnreadPage subject="pullRequest" reference={reference} failure={failure} onRetry={retry} />
    )
  }
  return (
    <Page>
      <Header detail={detail} reference={reference} onRefresh={refresh} refreshing={refreshing} />
      <RefreshFailed failure={freshFailure} />
      {tab === "overview" ? (
        <ReadyPanel detail={detail} onThreads={() => setThreads(true)} />
      ) : (
        <ReadySummary detail={detail} />
      )}
      <div className="-mt-4 flex flex-col gap-8">
        <PageTabs detail={detail} tab={tab} />
        {tab === "overview" ? (
          <Overview detail={detail} />
        ) : tab === "checks" ? (
          <ChecksTab checks={detail.checks} url={detail.pullRequest.checksUrl} />
        ) : (
          <CommitsTab reference={reference} />
        )}
      </div>
      {threads ? (
        <ThreadsDialog reference={reference} open={threads} onOpenChange={setThreads} />
      ) : null}
    </Page>
  )
}

/**
 * A pull request beside another page (`TargetLook.detail`: a session that works on it): its
 * state, people and branches, what keeps it from being merged, its description, discussions and
 * aside, read as its page reads them. The core's bar above it names it and leads to its page.
 */
export const PullRequestBeside = ({ target }: TargetDetailProps) => {
  const t = useT(GitHubMessages)
  const reference = target.label
  const { detail, failure, freshFailure, refreshing, refresh, retry } = usePullRequest(reference)
  const [threads, setThreads] = useState(false)
  if (detail === null) {
    return failure === null ? (
      <Reading />
    ) : (
      <NotRead subject="pullRequest" reference={reference} failure={failure} onRetry={retry} />
    )
  }
  const pr = detail.pullRequest
  return (
    <div className="flex flex-col gap-6 @container">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <Standing detail={detail} target={target.ref} />
          <IconButton
            size="sm"
            icon={RefreshCw}
            label={t("page.refresh")}
            className="ml-auto"
            onClick={refresh}
            pending={refreshing}
          />
        </div>
        <Authored author={pr.extras.author} createdAt={pr.createdAt} updatedAt={pr.updatedAt} />
        <Branches pullRequest={pr} />
        <Labels {...shownLabelsOf(pr.extras.labels, 8)} size="md" />
        <div className="flex flex-wrap items-center gap-2">
          <NextStepButton target={target.ref} />
          <ActionsMenu targets={[target.ref]} variant="outline" />
        </div>
      </header>
      <RefreshFailed failure={freshFailure} />
      <ReadyPanel detail={detail} onThreads={() => setThreads(true)} />
      <Overview detail={detail} />
      {threads ? (
        <ThreadsDialog reference={reference} open={threads} onOpenChange={setThreads} />
      ) : null}
    </div>
  )
}

/** `/p/github/pr/<owner>/<repo>/<n>[/<tab>]`: the page of one pull request. */
const PullRequestPage = ({ params }: PageProps) => {
  const route = parseRouteParam(params["*"] ?? "")
  const reference = route === null ? null : referenceOf(route.ref)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical("pullRequest"),
      pullRequest: pageField.reference(reference),
      tab: pageField.technical(route?.tab ?? null),
    },
  })
  if (route === null || reference === null) return <BadRoute subject="pullRequest" />
  return <PullRequestView key={reference} reference={reference} tab={detailTabOf(route.tab)} />
}

export default PullRequestPage
