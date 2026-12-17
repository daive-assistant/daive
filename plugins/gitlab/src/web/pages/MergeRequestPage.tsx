import { pageField } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Avatar,
  Badge,
  Banner,
  Breadcrumb,
  Button,
  CopyChip,
  EmptyState,
  ErrorState,
  IconButton,
  Page,
  PageNotFound,
  Pill,
  ProgressBar,
  RelativeTime,
  SkeletonRow,
  SkeletonText,
  Tabs,
  useDocumentTitle,
} from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import {
  ActionsMenu,
  ActivityBadge,
  hrefOf,
  NextStepButton,
  type PageProps,
  pluginRoute,
  type TargetDetailProps,
  usePageContext,
} from "@daive/sdk/web"
import { useAtom, useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowRight,
  ArrowUpRight,
  FileQuestion,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequestArrow,
  GitPullRequestClosed,
  ListChecks,
  type LucideIcon,
  MessageSquare,
  MessagesSquare,
  PlugZap,
  RefreshCw,
} from "lucide-react"
import type { CSSProperties } from "react"
import { useState } from "react"
import { GitLabMessages } from "../../messages.ts"
import type { LabelLook, MergeRequest, MergeRequestDetail, StageId } from "../../shared/model.ts"
import { PLUGIN_ID } from "../../shared/model.ts"
import { parseReference, parseRouteParam, referenceOf } from "../../shared/reference.ts"
import { Discussions } from "../components/Discussions.tsx"
import { STAGE_LOOKS, STAGE_TEXT } from "../components/looks.tsx"
import { MergePanel, MergeSummary } from "../components/MergePanel.tsx"
import { MergeRequestAside } from "../components/MergeRequestAside.tsx"
import {
  CommitsTab,
  PipelineTab,
  pipelineShapeOf,
  pipelineToneClassOf,
} from "../components/Tabs.tsx"
import { ThreadsDialog } from "../components/Threads.tsx"
import { commitsAtom, detailAtom, freshDetailAtom, pipelineAtom } from "../data/detail.ts"
import {
  DETAIL_TABS,
  type DetailTab,
  detailRouteOf,
  detailTabOf,
  discussionCountsOf,
  labelsShown,
  lifecycleToneOf,
  newestDetail,
  type ReadFailure,
  readFailureOf,
  withoutDraftPrefix,
} from "../model/detail.ts"
import { targetRefOf } from "../model/list.ts"
import { type GitLabReference, referencesIn } from "../model/references.ts"

/** The plugin's first page, where its list is: the way back from a merge request. */
const LIST_HREF = hrefOf(pluginRoute(PLUGIN_ID))

/** The settings of the plugin, where GitLab is connected. */
const SETTINGS_HREF = hrefOf(`/settings/plugins/${PLUGIN_ID}`)

/** Its lifecycle in a badge with its own shape. */
const StateBadge = ({ state }: { readonly state: MergeRequest["state"] }) => {
  const t = useT(GitLabMessages)
  const icon =
    state === "merged" ? GitMerge : state === "closed" ? GitPullRequestClosed : GitPullRequestArrow
  return (
    <Badge tone={lifecycleToneOf(state)} icon={icon}>
      {t(`badge.${state}`)}
    </Badge>
  )
}

/** Where it stands in its life, its icon and its words: never told by color alone. */
const StageMark = ({ stage }: { readonly stage: StageId }) => {
  const t = useT(GitLabMessages)
  const look = STAGE_LOOKS[stage]
  return (
    <span className={`inline-flex items-center gap-1.5 text-body ${STAGE_TEXT[look.tone]}`}>
      <look.icon aria-hidden className="size-4" />
      <span className="text-primary">{t(`stage.${stage}`)}</span>
    </span>
  )
}

/**
 * A label in GitLab's colors, the theme's neutral chip when GitLab gave none. Its colors are data
 * of the instance, never a color of Daive's; on the dark theme they are toned down.
 */
const LabelChip = ({ label }: { readonly label: LabelLook }) => (
  <span
    className={`inline-flex h-5 max-w-40 min-w-0 shrink items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap ${
      label.color === ""
        ? "bg-sunken text-secondary ring-1 ring-subtle ring-inset"
        : "bg-(--label) text-(--label-text) dark:bg-[color-mix(in_oklab,var(--label)_24%,transparent)] dark:text-[color-mix(in_oklab,var(--label)_55%,white)] dark:ring-1 dark:ring-[color-mix(in_oklab,var(--label)_50%,transparent)] dark:ring-inset"
    }`}
    style={
      label.color === ""
        ? undefined
        : ({ "--label": label.color, "--label-text": label.textColor } as CSSProperties)
    }
  >
    <span className="truncate">{label.name}</span>
  </span>
)

const Labels = ({ labels }: { readonly labels: ReadonlyArray<LabelLook> }) => {
  const { shown, rest } = labelsShown(labels, 8)
  return shown.length === 0 ? null : (
    <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-1">
      {shown.map((label) => (
        <LabelChip key={label.name} label={label} />
      ))}
      {rest.length === 0 ? null : (
        <span title={rest.map((one) => one.name).join(", ")} className="text-small text-tertiary">
          +{rest.length}
        </span>
      )}
    </span>
  )
}

/** The lines a merge request adds and deletes, in green and red, and said in words. */
const DiffSize = ({
  stats,
}: {
  readonly stats: { readonly additions: number; readonly deletions: number }
}) => {
  const t = useT(GitLabMessages)
  const f = useFormatters()
  const additions = f.number(stats.additions)
  const deletions = f.number(stats.deletions)
  const said = t("list.diffStats", {
    additions: stats.additions,
    deletions: stats.deletions,
  })
  return (
    <span title={said} className="inline-flex shrink-0 items-center gap-1 tabular-nums">
      <span aria-hidden className="text-success">
        +{additions}
      </span>
      <span aria-hidden className="text-danger">
        −{deletions}
      </span>
      <span className="sr-only">{said}</span>
    </span>
  )
}

/** Its header: the way back; reference, state, stage, pills; title; author; branches; labels. */
const Header = ({
  detail,
  reference,
  onRefresh,
  refreshing,
}: {
  readonly detail: MergeRequestDetail
  readonly reference: string
  readonly onRefresh: () => void
  readonly refreshing: boolean
}) => {
  const t = useT(GitLabMessages)
  const mr = detail.mergeRequest
  const target = targetRefOf(mr)
  const title = withoutDraftPrefix(mr.title)
  useDocumentTitle(`${reference} · ${title}`)
  return (
    <header className="flex flex-col gap-3">
      <Breadcrumb steps={[{ label: t("page.back"), href: LIST_HREF }]} />
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="shrink-0 font-mono text-body">
              <span className="text-secondary">{mr.project}</span>
              <span className="text-tertiary">!{mr.iid}</span>
            </span>
            <StateBadge state={mr.state} />
            {mr.state === "opened" ? <StageMark stage={detail.stage} /> : null}
            {mr.draft ? <Pill>{t("badge.draft")}</Pill> : null}
            <ActivityBadge target={target} />
          </div>
          <h1 className="text-display text-primary">{title}</h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-secondary">
            <Avatar
              name={mr.extras.author.name}
              src={mr.extras.author.avatarUrl ?? undefined}
              size="md"
              labelled={false}
            />
            <span>
              <span className="font-medium text-primary">{mr.extras.author.name}</span>{" "}
              {t("page.opened")} <RelativeTime at={Date.parse(mr.extras.createdAt)} />
            </span>
            <span aria-hidden className="text-disabled">
              ·
            </span>
            <span>
              {t("page.updatedShort")} <RelativeTime at={Date.parse(mr.updatedAt)} />
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <GitBranch aria-hidden className="size-3.5 text-tertiary" />
            <CopyChip value={mr.sourceBranch} label={t("page.copyBranch")} />
            <ArrowRight aria-hidden className="size-3.5 text-tertiary" />
            <CopyChip value={mr.targetBranch} label={t("page.copyBranch")} />
          </div>
          <Labels labels={mr.extras.labels} />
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
              href={mr.url}
              target="_blank"
              rel="noreferrer noopener"
            >
              {t("page.openOnGitLab")}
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

/** A reference in a description, as GitLab links it: a merge request opens in Daive. */
const ReferenceLink = ({
  text,
  reference,
}: {
  readonly text: string
  readonly reference: GitLabReference
}) =>
  reference._tag === "MergeRequest" ? (
    <a
      href={hrefOf(detailRouteOf(`${reference.project}!${reference.iid}`, "overview"))}
      className="font-medium text-accent hover:underline"
    >
      {text}
    </a>
  ) : (
    <a
      href={reference.url}
      target="_blank"
      rel="noreferrer noopener"
      className="font-medium text-accent hover:underline"
    >
      {text}
    </a>
  )

/** The description, boxed, its tasks counted above it. */
const Description = ({ detail }: { readonly detail: MergeRequestDetail }) => {
  const t = useT(GitLabMessages)
  const tasks = detail.facts.tasks
  return (
    <section className="flex flex-col gap-3" aria-labelledby="mr-description">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="mr-description" className="text-heading text-primary">
          {t("page.description")}
        </h2>
        {tasks === null || tasks.count === 0 ? null : (
          <span className="flex items-center gap-2 text-small text-secondary">
            <ListChecks aria-hidden className="size-3.5 text-tertiary" />
            {t("page.tasks", { done: tasks.completed, count: tasks.count })}
            <ProgressBar
              value={tasks.completed}
              max={tasks.count}
              label={t("page.tasks", { done: tasks.completed, count: tasks.count })}
              className="w-20"
            />
          </span>
        )}
      </div>
      <div className="rounded-xl border border-default bg-raised px-5 py-4">
        {detail.description.trim() === "" ? (
          <p className="text-body text-tertiary italic">{t("page.noDescription")}</p>
        ) : (
          <Markdown
            source={detail.description}
            variant="conversation"
            references={(text) =>
              referencesIn(text, detail.mergeRequest.project, detail.mergeRequest.url).map(
                (found) => ({
                  start: found.start,
                  end: found.end,
                  chip: <ReferenceLink text={found.text} reference={found.reference} />,
                }),
              )
            }
          />
        )}
      </div>
      {detail.descriptionCut ? (
        <p className="text-small text-secondary">
          {t("page.descriptionCut")}{" "}
          <a
            href={detail.mergeRequest.url}
            target="_blank"
            rel="noreferrer noopener"
            className="text-accent underline"
          >
            {t("page.openOnGitLab")}
          </a>
        </p>
      ) : null}
    </section>
  )
}

/** The overview: description and discussions, the aside beside them. */
const Overview = ({
  detail,
  reference,
}: {
  readonly detail: MergeRequestDetail
  readonly reference: string
}) => (
  <div className="flex flex-col gap-10 @[1000px]:flex-row @[1000px]:items-start">
    <div className="flex min-w-0 flex-1 flex-col gap-10">
      <Description detail={detail} />
      <Discussions
        key={reference}
        discussions={detail.discussions}
        cut={detail.discussionsCut}
        url={detail.mergeRequest.url}
      />
    </div>
    <aside className="flex w-full shrink-0 flex-col gap-7 @[1000px]:w-[320px] @[1200px]:w-[340px]">
      <MergeRequestAside
        mergeRequest={detail.mergeRequest}
        facts={detail.facts}
        discussions={detail.discussions}
        workspace={detail.workspace}
        target={targetRefOf(detail.mergeRequest)}
      />
    </aside>
  </div>
)

const TAB_ICONS: Readonly<Record<Exclude<DetailTab, "pipeline">, LucideIcon>> = {
  overview: MessagesSquare,
  commits: GitCommitHorizontal,
}

/**
 * Its tabs: the unresolved threads in amber on the overview, the commits counted with the diff's
 * size, the pipeline's icon in its tone.
 */
const PageTabs = ({
  detail,
  reference,
  tab,
}: {
  readonly detail: MergeRequestDetail
  readonly reference: string
  readonly tab: DetailTab
}) => {
  const t = useT(GitLabMessages)
  const mr = detail.mergeRequest
  const unresolved = discussionCountsOf(detail.discussions).unresolved
  const commits = useAtomValue(commitsAtom(reference))
  const commitCount = AsyncResult.isSuccess(commits)
    ? commits.value.commits.length + commits.value.more
    : undefined
  const stats = mr.extras.diffStats
  return (
    <Tabs
      value={tab}
      aria-label={t("page.tabs")}
      items={DETAIL_TABS.map((one) => ({
        value: one,
        label: t(`page.tab.${one}`),
        icon: one === "pipeline" ? pipelineShapeOf(mr.pipeline) : TAB_ICONS[one],
        ...(one === "pipeline"
          ? { iconClassName: pipelineToneClassOf(mr.pipeline) }
          : one === "commits"
            ? { count: commitCount }
            : {}),
        badge:
          one === "overview" && unresolved > 0 ? (
            <span
              title={t("list.threads", { count: unresolved })}
              className="inline-flex h-5 items-center gap-1 rounded-md bg-waiting-soft px-1.5 text-small font-medium text-waiting ring-1 ring-waiting-line ring-inset"
            >
              <MessageSquare aria-hidden className="size-3" />
              {unresolved}
              <span className="sr-only">{t("list.threads", { count: unresolved })}</span>
            </span>
          ) : one === "commits" && stats !== null ? (
            <span className="text-small font-normal">
              <DiffSize stats={stats} />
            </span>
          ) : undefined,
        href: hrefOf(detailRouteOf(reference, one)),
      }))}
    />
  )
}

/** While it is read for the first time. */
const Loading = () => {
  const t = useT(GitLabMessages)
  return (
    <Page>
      <Breadcrumb steps={[{ label: t("page.back"), href: LIST_HREF }]} />
      <div className="flex flex-col gap-3" aria-busy>
        <span className="sr-only">{t("page.loading")}</span>
        <SkeletonText />
        <SkeletonRow />
        <SkeletonRow />
        <SkeletonRow />
      </div>
    </Page>
  )
}

/** Why it could not be read the first time: gone, GitLab not set up, or GitLab failing. */
const Failed = ({
  reference,
  failure,
  onRetry,
}: {
  readonly reference: string
  readonly failure: ReadFailure
  readonly onRetry: () => void
}) => {
  const t = useT(GitLabMessages)
  const text = useText()
  const back = { label: t("page.notFound.action"), href: LIST_HREF }
  if (failure.reason === "missing") {
    return (
      <PageNotFound
        title={t("page.notFound.title")}
        description={t("page.notFound.body", { reference })}
        icon={FileQuestion}
        breadcrumb={[{ label: t("page.back"), href: LIST_HREF }]}
        back={back}
      />
    )
  }
  if (failure.reason === "notConfigured") {
    return (
      <Page>
        <Breadcrumb steps={[{ label: t("page.back"), href: LIST_HREF }]} />
        <EmptyState
          size="hero"
          icon={PlugZap}
          title={t("list.notConfigured.title")}
          description={t("list.notConfigured.body")}
          primary={
            <Button variant="primary" href={SETTINGS_HREF}>
              {t("list.notConfigured.action")}
            </Button>
          }
        />
      </Page>
    )
  }
  return (
    <Page>
      <Breadcrumb steps={[{ label: t("page.back"), href: LIST_HREF }]} />
      <ErrorState
        size="page"
        title={t("page.failed", { reference, reason: text(failure.message) })}
        onRetry={onRetry}
        secondary={
          <Button variant="ghost" href={LIST_HREF}>
            {t("page.notFound.action")}
          </Button>
        }
      />
    </Page>
  )
}

/**
 * What Daive holds of a merge request, read again as its data sources read, or from GitLab at once
 * with `refresh`: the newest of the two reads, why the first read failed, why a Refresh failed.
 */
const useDetail = (reference: string) => {
  const ask = parseReference(reference)
  const held = useAtomValue(detailAtom(reference))
  const refreshHeld = useAtomRefresh(detailAtom(reference))
  const [fresh, readFresh] = useAtom(freshDetailAtom(reference))
  const refreshPipeline = useAtomRefresh(pipelineAtom(reference))
  const refreshCommits = useAtomRefresh(commitsAtom(reference))
  const detail = newestDetail(
    AsyncResult.isSuccess(held) ? held.value : null,
    AsyncResult.isSuccess(fresh) ? fresh.value : null,
  )
  const refresh = () => {
    if (ask !== null) readFresh({ payload: { ...ask, fresh: true } })
    refreshPipeline()
    refreshCommits()
  }
  return {
    detail,
    /** The first read failed: why, while nothing is shown. */
    failure: detail === null && AsyncResult.isFailure(held) ? readFailureOf(held.cause) : null,
    /** A Refresh that failed while an earlier read is shown. */
    freshFailure: AsyncResult.isFailure(fresh) ? readFailureOf(fresh.cause) : null,
    refreshing: fresh.waiting,
    refresh,
    retry: () => {
      refreshHeld()
      refresh()
    },
  }
}

/**
 * One merge request: what Daive holds of it, read again as its data sources read, or from GitLab
 * at once with Refresh. It is merged, approved and answered on GitLab; Daive's actions on it are
 * launched from its header, and what ran on it is listed beside it.
 */
const MergeRequestView = ({
  reference,
  tab,
}: {
  readonly reference: string
  readonly tab: DetailTab
}) => {
  const t = useT(GitLabMessages)
  const { detail, failure, freshFailure, refreshing, refresh, retry } = useDetail(reference)
  const [threads, setThreads] = useState(false)

  if (detail === null) {
    return failure === null ? (
      <Loading />
    ) : (
      <Failed reference={reference} failure={failure} onRetry={retry} />
    )
  }

  const mr = detail.mergeRequest
  return (
    <Page>
      <Header detail={detail} reference={reference} onRefresh={refresh} refreshing={refreshing} />
      {freshFailure === null ? null : (
        <Banner tone="waiting" variant="inline">
          {t("page.refreshFailed")} <TextView text={freshFailure.message} />
        </Banner>
      )}
      {tab === "overview" ? (
        <MergePanel
          mergeRequest={mr}
          facts={detail.facts}
          reference={reference}
          pipelineHref={hrefOf(detailRouteOf(reference, "pipeline"))}
          onThreads={() => setThreads(true)}
          onRefresh={refresh}
        />
      ) : (
        <MergeSummary
          mergeRequest={mr}
          facts={detail.facts}
          overviewHref={detailRouteOf(reference, "overview")}
        />
      )}
      <div className="-mt-4 flex flex-col gap-8">
        <PageTabs detail={detail} reference={reference} tab={tab} />
        {tab === "overview" ? (
          <Overview detail={detail} reference={reference} />
        ) : tab === "pipeline" ? (
          <PipelineTab reference={reference} />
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
 * A merge request beside another page (`TargetLook.detail`: a session that works on it): its
 * state, people and branches, what keeps it from being merged, its description, discussions and
 * aside, read as its page reads them. The core's bar above it names it and leads to its page.
 */
export const MergeRequestBeside = ({ target }: TargetDetailProps) => {
  const t = useT(GitLabMessages)
  const text = useText()
  const reference = target.label
  const { detail, failure, freshFailure, refreshing, refresh, retry } = useDetail(reference)
  const [threads, setThreads] = useState(false)

  if (parseReference(reference) === null || failure?.reason === "missing") {
    return (
      <EmptyState
        icon={FileQuestion}
        title={t("page.notFound.title")}
        description={t("page.notFound.body", { reference })}
      />
    )
  }
  if (detail === null) {
    if (failure === null) {
      return (
        <div className="flex flex-col gap-3" aria-busy>
          <span className="sr-only">{t("page.loading")}</span>
          <SkeletonText />
          <SkeletonRow />
          <SkeletonRow />
        </div>
      )
    }
    return failure.reason === "notConfigured" ? (
      <EmptyState
        icon={PlugZap}
        title={t("list.notConfigured.title")}
        description={t("list.notConfigured.body")}
        primary={
          <Button variant="primary" href={SETTINGS_HREF}>
            {t("list.notConfigured.action")}
          </Button>
        }
      />
    ) : (
      <ErrorState
        title={t("page.failed", { reference, reason: text(failure.message) })}
        onRetry={retry}
      />
    )
  }
  const mr = detail.mergeRequest
  return (
    <div className="flex flex-col gap-6 @container">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <StateBadge state={mr.state} />
          {mr.state === "opened" ? <StageMark stage={detail.stage} /> : null}
          {mr.draft ? <Pill>{t("badge.draft")}</Pill> : null}
          <ActivityBadge target={target.ref} />
          <IconButton
            size="sm"
            icon={RefreshCw}
            label={t("page.refresh")}
            className="ml-auto"
            onClick={refresh}
            pending={refreshing}
          />
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-secondary">
          <Avatar
            name={mr.extras.author.name}
            src={mr.extras.author.avatarUrl ?? undefined}
            size="sm"
            labelled={false}
          />
          <span>
            <span className="font-medium text-primary">{mr.extras.author.name}</span>{" "}
            {t("page.opened")} <RelativeTime at={Date.parse(mr.extras.createdAt)} />
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <GitBranch aria-hidden className="size-3.5 text-tertiary" />
          <CopyChip value={mr.sourceBranch} label={t("page.copyBranch")} />
          <ArrowRight aria-hidden className="size-3.5 text-tertiary" />
          <CopyChip value={mr.targetBranch} label={t("page.copyBranch")} />
        </div>
        <Labels labels={mr.extras.labels} />
        <div className="flex flex-wrap items-center gap-2">
          <NextStepButton target={target.ref} />
          <ActionsMenu targets={[target.ref]} variant="outline" />
        </div>
      </header>
      {freshFailure === null ? null : (
        <Banner tone="waiting" variant="inline">
          {t("page.refreshFailed")} <TextView text={freshFailure.message} />
        </Banner>
      )}
      <MergePanel
        mergeRequest={mr}
        facts={detail.facts}
        reference={reference}
        pipelineHref={hrefOf(detailRouteOf(reference, "pipeline"))}
        onThreads={() => setThreads(true)}
        onRefresh={refresh}
      />
      <Overview detail={detail} reference={reference} />
      {threads ? (
        <ThreadsDialog reference={reference} open={threads} onOpenChange={setThreads} />
      ) : null}
    </div>
  )
}

/** `/p/gitlab/mr/<group/project>!<iid>[/<tab>]`: the page of one merge request. */
const MergeRequestPage = ({ params }: PageProps) => {
  const t = useT(GitLabMessages)
  const route = parseRouteParam(params["*"] ?? params.ref ?? "")
  const reference = route === null ? null : referenceOf(route.ref)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical("mergeRequest"),
      mergeRequest: pageField.reference(reference),
      tab: pageField.technical(route?.tab ?? null),
    },
  })
  if (route === null || reference === null) {
    return (
      <PageNotFound
        title={t("page.badRoute.title")}
        description={t("page.badRoute.body")}
        icon={FileQuestion}
        breadcrumb={[{ label: t("page.back"), href: LIST_HREF }]}
        back={{ label: t("page.notFound.action"), href: LIST_HREF }}
      />
    )
  }
  return <MergeRequestView key={reference} reference={reference} tab={detailTabOf(route.tab)} />
}

export default MergeRequestPage
