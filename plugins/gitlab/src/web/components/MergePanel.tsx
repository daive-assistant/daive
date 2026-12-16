import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button, RelativeTime } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import {
  ArrowRight,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  GitBranchPlus,
  GitCompareArrows,
  GitMerge,
  GitPullRequestClosed,
  Hand,
  HelpCircle,
  ListChecks,
  LoaderCircle,
  type LucideIcon,
  MessageSquare,
  PenLine,
  RefreshCw,
  TriangleAlert,
  UserRoundPlus,
  Workflow,
} from "lucide-react"
import { GitLabMessages } from "../../messages.ts"
import type { ApprovalRule, MergeRequest, MergeRequestFacts } from "../../shared/model.ts"
import { type Blocker, mergePanelOf } from "../model/detail.ts"
import { FailedJobsButton } from "./FailedJobs.tsx"

const ICONS: Readonly<Record<Blocker["_tag"], LucideIcon>> = {
  draft: PenLine,
  conflicts: GitCompareArrows,
  pipelineFailed: TriangleAlert,
  pipelineRunning: LoaderCircle,
  pipelineMissing: CircleDashed,
  threads: MessageSquare,
  approvals: UserRoundPlus,
  requestedChanges: CircleAlert,
  needsRebase: GitBranchPlus,
  blocked: Workflow,
  externalChecks: ListChecks,
  commitsStatus: ListChecks,
  jira: HelpCircle,
  other: HelpCircle,
}

const BlockerText = ({ blocker }: { readonly blocker: Blocker }) => {
  const t = useT(GitLabMessages)
  const f = useFormatters()
  switch (blocker._tag) {
    case "threads":
      return <>{t("blocker.threads", { count: blocker.count })}</>
    case "approvals":
      return <>{t("blocker.approvals", { count: blocker.left })}</>
    case "requestedChanges":
      return <>{t("blocker.requestedChanges", { names: f.list(blocker.names) })}</>
    case "other":
      return <>{t("blocker.other", { status: blocker.status })}</>
    default:
      return <>{t(`blocker.${blocker._tag}`)}</>
  }
}

/** A small secondary link-button of a blocker's line ("See the pipeline"). */
const LineLink = ({
  href,
  external,
  children,
}: {
  readonly href: string
  readonly external?: boolean
  readonly children: string
}) => (
  <Button
    variant="secondary"
    size="sm"
    href={href}
    iconEnd={external === true ? ArrowUpRight : ArrowRight}
    {...(external === true ? { target: "_blank", rel: "noreferrer noopener" } : {})}
  >
    {children}
  </Button>
)

/** A blocker's line: its icon, its sentence, then what I can do about it. */
const BlockerLine = ({
  blocker,
  mergeRequest,
  rules: rules_,
  reference,
  pipelineHref,
  onThreads,
}: {
  readonly blocker: Blocker
  readonly rules: ReadonlyArray<ApprovalRule>
  readonly mergeRequest: MergeRequest
  readonly reference: string
  readonly pipelineHref: string
  readonly onThreads: () => void
}) => {
  const t = useT(GitLabMessages)
  const f = useFormatters()
  const Icon = ICONS[blocker._tag]
  // The rules still waiting, each with who may approve it.
  const rules = rules_.filter((rule) => !rule.approved)
  const strong = blocker._tag === "pipelineFailed" || blocker._tag === "conflicts"
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-waiting-line/60 px-4 py-3 first:border-t-0">
      <Icon
        aria-hidden
        className={`size-4 shrink-0 ${strong ? "text-danger-dot" : "text-waiting-dot"} ${
          blocker._tag === "pipelineRunning" ? "motion-safe:animate-spin" : ""
        }`}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body text-primary">
          <BlockerText blocker={blocker} />
        </span>
        {blocker._tag === "approvals" && rules.length > 0 ? (
          <span className="text-small text-secondary">
            {f.list(
              rules.map((rule) =>
                t("merge.rule", {
                  name: rule.name,
                  approved: rule.approvedBy.length,
                  required: rule.required,
                  who: f.list(
                    rule.eligible.map((one) => one.name),
                    "disjunction",
                  ),
                }),
              ),
            )}
          </span>
        ) : null}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {blocker._tag === "draft" ||
        blocker._tag === "conflicts" ||
        blocker._tag === "needsRebase" ||
        blocker._tag === "blocked" ||
        blocker._tag === "other" ? (
          <LineLink href={mergeRequest.url} external>
            {t("merge.seeOnGitLab")}
          </LineLink>
        ) : null}
        {blocker._tag === "pipelineFailed" ? (
          <FailedJobsButton reference={reference} pipelineUrl={mergeRequest.pipelineUrl} />
        ) : null}
        {blocker._tag === "pipelineFailed" ||
        blocker._tag === "pipelineRunning" ||
        blocker._tag === "pipelineMissing" ? (
          <LineLink href={pipelineHref}>{t("merge.seePipeline")}</LineLink>
        ) : null}
        {blocker._tag === "threads" ? (
          // In amber as on the list: the threads are what waits on me.
          <button
            type="button"
            onClick={onThreads}
            className="inline-flex h-control-sm items-center gap-1.5 rounded-md bg-waiting-soft px-2.5 text-small font-medium text-waiting ring-1 ring-waiting-line ring-inset transition-colors hover:bg-waiting-soft/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <MessageSquare aria-hidden className="size-3.5" />
            {t("merge.seeThreads")}
            <ArrowRight aria-hidden className="size-3.5" />
          </button>
        ) : null}
      </span>
    </li>
  )
}

/**
 * The merge panel, above the tabs, read-only: Daive never merges. What keeps it from being merged,
 * each with where to see it; "Ready to merge" with the way to GitLab; that GitLab does not say
 * yet; or how it ended.
 */
export const MergePanel = ({
  mergeRequest,
  facts,
  reference,
  pipelineHref,
  onThreads,
  onRefresh,
}: {
  readonly mergeRequest: MergeRequest
  readonly facts: MergeRequestFacts
  readonly reference: string
  readonly pipelineHref: string
  readonly onThreads: () => void
  readonly onRefresh: () => void
}) => {
  const t = useT(GitLabMessages)
  const panel = mergePanelOf(mergeRequest, facts)
  const diverged =
    facts.divergedCommits !== null &&
    facts.divergedCommits > 0 &&
    mergeRequest.state === "opened" ? (
      <p className="flex items-center gap-2 border-t border-waiting-line/60 px-4 py-2 text-small text-secondary">
        <GitBranchPlus aria-hidden className="size-3.5 text-tertiary" />
        {t("merge.diverged", {
          target: mergeRequest.targetBranch,
          count: facts.divergedCommits,
        })}
      </p>
    ) : null
  switch (panel._tag) {
    case "Blocked":
      return (
        <section
          aria-labelledby="merge-panel"
          className="overflow-hidden rounded-xl border border-waiting-line bg-waiting-soft/40"
        >
          <h2
            id="merge-panel"
            className="flex items-center gap-2 px-4 pt-3 pb-1 text-body font-semibold text-waiting"
          >
            <Hand aria-hidden className="size-4" />
            {t("merge.blocked", { count: panel.blockers.length })}
          </h2>
          <ul>
            {panel.blockers.map((blocker) => (
              <BlockerLine
                key={blocker._tag}
                blocker={blocker}
                mergeRequest={mergeRequest}
                rules={facts.approvalRules}
                reference={reference}
                pipelineHref={pipelineHref}
                onThreads={onThreads}
              />
            ))}
          </ul>
          {diverged}
        </section>
      )
    case "Ready":
      return (
        <section className="overflow-hidden rounded-xl border border-success-line bg-success-soft/40">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <CircleCheck aria-hidden className="size-5 shrink-0 text-success-dot" />
            <div className="flex min-w-0 flex-1 flex-col">
              <h2 className="text-body font-semibold text-success">{t("merge.ready")}</h2>
              <p className="text-small text-secondary">{t("merge.readyBody")}</p>
            </div>
            {/* Secondary: Daive does not merge, GitLab does. */}
            <Button
              variant="secondary"
              icon={GitMerge}
              iconEnd={ArrowUpRight}
              href={mergeRequest.url}
              target="_blank"
              rel="noreferrer noopener"
            >
              {t("merge.onGitLab")}
            </Button>
          </div>
          {diverged}
        </section>
      )
    case "Unknown":
      return (
        <section className="flex flex-wrap items-center gap-3 rounded-xl border border-default bg-sunken px-4 py-3">
          <CircleDashed aria-hidden className="size-4 text-tertiary" />
          <p className="min-w-0 flex-1 text-body text-secondary">{t("merge.unknown")}</p>
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={onRefresh}>
            {t("merge.refresh")}
          </Button>
        </section>
      )
    case "Merged":
      return (
        <section className="flex flex-wrap items-center gap-2 rounded-xl border border-working-line bg-working-soft/40 px-4 py-3 text-body text-working">
          <GitMerge aria-hidden className="size-4" />
          {facts.mergeUser === null
            ? t("merge.merged")
            : t("merge.mergedBy", { name: facts.mergeUser.name })}
          {facts.mergedAt === null ? null : (
            <span className="text-secondary">
              <RelativeTime at={Date.parse(facts.mergedAt)} />
            </span>
          )}
        </section>
      )
    case "Closed":
      return (
        <section className="flex flex-wrap items-center gap-2 rounded-xl border border-default bg-sunken px-4 py-3 text-body text-secondary">
          <GitPullRequestClosed aria-hidden className="size-4 text-danger-dot" />
          {t("merge.closed")}
          {facts.closedAt === null ? null : (
            <span className="text-tertiary">
              <RelativeTime at={Date.parse(facts.closedAt)} />
            </span>
          )}
        </section>
      )
  }
}

/** On the other tabs: the panel in one line, and the way back to it. */
export const MergeSummary = ({
  mergeRequest,
  facts,
  overviewHref,
}: {
  readonly mergeRequest: MergeRequest
  readonly facts: MergeRequestFacts
  readonly overviewHref: string
}) => {
  const t = useT(GitLabMessages)
  const panel = mergePanelOf(mergeRequest, facts)
  if (panel._tag !== "Blocked" && panel._tag !== "Ready") return null
  return (
    <a
      href={hrefOf(overviewHref)}
      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-small ring-1 ring-inset hover:bg-hover ${
        panel._tag === "Ready" ? "text-success ring-success-line" : "text-waiting ring-waiting-line"
      }`}
    >
      {panel._tag === "Ready" ? (
        <CircleCheck aria-hidden className="size-4" />
      ) : (
        <Hand aria-hidden className="size-4" />
      )}
      <span className="font-medium">
        {panel._tag === "Ready"
          ? t("merge.ready")
          : t("merge.blocked", { count: panel.blockers.length })}
      </span>
      <ArrowRight aria-hidden className="ml-auto size-3.5" />
    </a>
  )
}
