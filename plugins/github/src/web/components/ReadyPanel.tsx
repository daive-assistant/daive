import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Avatar, Button, RelativeTime } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import {
  ArrowRight,
  ArrowUpRight,
  CircleCheck,
  CircleDashed,
  GitMerge,
  GitPullRequestClosed,
  Hand,
} from "lucide-react"
import type { ReactNode } from "react"
import { GitHubMessages } from "../../messages.ts"
import type { PullRequest, PullRequestDetail } from "../../shared/model.ts"
import { whyNotReady } from "../../shared/ready.ts"
import { detailRouteOf, discussionCountsOf } from "../model/detail.ts"
import { reviewersInOrder } from "../model/list.ts"
import { ChecksLine, ChecksNotes } from "./Checks.tsx"
import { Verdict } from "./Discussions.tsx"
import { LinkedLine, routeOfLinked } from "./Parts.tsx"

/**
 * Where a pull request stands, above its tabs, read-only: Daive never merges. Why it is not ready
 * in one line (`whyNotReady`, as its row and Claude's read say it), then its checks, its reviews,
 * its threads and the issues it closes.
 */

/** The state of the panel: ready, held back, or over. */
const stateOf = (pr: PullRequest) =>
  pr.state !== "open" ? pr.state : whyNotReady(pr).length === 0 ? "ready" : "held"

const TONES = {
  ready: {
    icon: CircleCheck,
    frame: "border-success-line bg-success-soft/40",
    text: "text-success",
  },
  held: { icon: Hand, frame: "border-waiting-line bg-waiting-soft/40", text: "text-waiting" },
  merged: { icon: GitMerge, frame: "border-working-line bg-working-soft/40", text: "text-working" },
  closed: { icon: GitPullRequestClosed, frame: "border-default bg-sunken", text: "text-secondary" },
} as const

/** "Ready to merge", "Not ready: e2e failed, 1 approval missing", "Merged on GitHub by Alice". */
export const ReadyLine = ({ detail }: { readonly detail: PullRequestDetail }) => {
  const t = useT(GitHubMessages)
  const text = useText()
  const f = useFormatters()
  const { pullRequest: pr, facts } = detail
  const at = pr.state === "merged" ? facts.mergedAt : facts.closedAt
  switch (stateOf(pr)) {
    case "ready":
      return <>{t("merge.ready")}</>
    case "held":
      return <>{t("ready.missing", { reasons: f.list(whyNotReady(pr).map(text)) })}</>
    case "merged":
    case "closed":
      return (
        <>
          {pr.state === "closed"
            ? t("merge.closed")
            : facts.mergedBy === null
              ? t("merge.merged")
              : t("merge.mergedBy", { name: facts.mergedBy.name })}{" "}
          {at === null ? null : (
            <span className="font-normal text-secondary">
              <RelativeTime at={Date.parse(at)} />
            </span>
          )}
        </>
      )
  }
}

/** A line of the panel: its name, then what it says. */
const Line = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="grid grid-cols-1 gap-x-4 gap-y-1 border-t border-subtle px-4 py-2.5 text-body @xl:grid-cols-[6rem_minmax(0,1fr)]">
    <dt className="text-small leading-5 text-tertiary">{label}</dt>
    <dd className="min-w-0">{children}</dd>
  </div>
)

/** Who reviews it and what they say, who holds it back first; how many approvals are missing. */
const Reviews = ({ pullRequest }: { readonly pullRequest: PullRequest }) => {
  const t = useT(GitHubMessages)
  const reviewers = reviewersInOrder(pullRequest.extras.reviewers)
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
      {reviewers.length === 0 ? (
        <li className="text-secondary">{t("reviews.none")}</li>
      ) : (
        reviewers.map((one) => (
          <li key={one.username} className="inline-flex min-w-0 items-center gap-1.5">
            <Avatar name={one.name} src={one.avatarUrl ?? undefined} size="sm" labelled={false} />
            <span className="truncate text-primary">{one.name}</span>
            <Verdict state={one.state} />
          </li>
        ))
      )}
      {pullRequest.approvalsLeft === 0 ? null : (
        <li className="text-small text-waiting">
          {t("ready.approvals", { count: pullRequest.approvalsLeft })}
        </li>
      )}
    </ul>
  )
}

export const ReadyPanel = ({
  detail,
  onThreads,
}: {
  readonly detail: PullRequestDetail
  readonly onThreads: () => void
}) => {
  const t = useT(GitHubMessages)
  const { pullRequest: pr, checks, facts } = detail
  const state = stateOf(pr)
  const tone = TONES[state]
  const threads = discussionCountsOf(detail.discussions)
  return (
    <section
      aria-labelledby="ready-panel"
      className={`@container overflow-hidden rounded-xl border ${tone.frame}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <tone.icon aria-hidden className={`size-5 shrink-0 ${tone.text}`} />
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id="ready-panel" className={`text-body font-semibold ${tone.text}`}>
            <ReadyLine detail={detail} />
          </h2>
          {state === "ready" ? (
            <p className="text-small text-secondary">{t("merge.readyBody")}</p>
          ) : null}
          {facts.autoMerge && pr.state === "open" ? (
            <p className="text-small text-secondary">{t("merge.auto")}</p>
          ) : null}
        </div>
        {/* Secondary: Daive does not merge, GitHub does. */}
        {pr.state === "open" ? (
          <Button
            variant="secondary"
            size="sm"
            icon={state === "ready" ? GitMerge : undefined}
            iconEnd={ArrowUpRight}
            href={pr.url}
            target="_blank"
            rel="noreferrer noopener"
          >
            {t(state === "ready" ? "merge.onGitHub" : "merge.seeOnGitHub")}
          </Button>
        ) : null}
      </div>
      <dl className="bg-raised">
        <Line label={t("page.tab.checks")}>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <ChecksLine checks={checks} />
              {checks.checks.length === 0 ? null : (
                <a
                  href={hrefOf(detailRouteOf(pr, "checks"))}
                  className="inline-flex items-center gap-1 text-small text-secondary hover:text-accent"
                >
                  {t("merge.seeChecks")}
                  <ArrowRight aria-hidden className="size-3.5" />
                </a>
              )}
            </div>
            <ChecksNotes checks={checks} />
          </div>
        </Line>
        <Line label={t("field.reviewDecision")}>
          <Reviews pullRequest={pr} />
        </Line>
        {threads.unresolved + threads.resolved === 0 ? null : (
          <Line label={t("function.threads")}>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className={threads.unresolved > 0 ? "text-waiting" : "text-success"}>
                {t("threads.counts", { open: threads.unresolved, resolved: threads.resolved })}
              </span>
              {threads.unresolved === 0 ? null : (
                <button
                  type="button"
                  onClick={onThreads}
                  className="inline-flex items-center gap-1 rounded text-small text-secondary hover:text-accent focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {t("merge.seeThreads")}
                  <ArrowRight aria-hidden className="size-3.5" />
                </button>
              )}
            </span>
          </Line>
        )}
        {pr.closes.length === 0 ? null : (
          <Line label={t("field.closes")}>
            <ul className="flex flex-col gap-1">
              {pr.closes.map((one) => (
                <li key={one.id} className="min-w-0">
                  <LinkedLine linked={one} route={routeOfLinked(one, "issue")} />
                </li>
              ))}
            </ul>
          </Line>
        )}
      </dl>
      {facts.draftReview === null ? null : (
        <p className="flex items-center gap-2 border-t border-subtle bg-raised px-4 py-2.5 text-small text-secondary">
          <CircleDashed aria-hidden className="size-3.5 text-waiting-dot" />
          {t("review.waitingDraft")}
        </p>
      )}
    </section>
  )
}

/** On the other tabs: the panel in one line, and the way back to it. */
export const ReadySummary = ({ detail }: { readonly detail: PullRequestDetail }) => {
  const tone = TONES[stateOf(detail.pullRequest)]
  return (
    <a
      href={hrefOf(detailRouteOf(detail.pullRequest, "overview"))}
      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-small hover:bg-hover ${tone.frame} ${tone.text}`}
    >
      <tone.icon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 font-medium">
        <ReadyLine detail={detail} />
      </span>
      <ArrowRight aria-hidden className="size-3.5 shrink-0" />
    </a>
  )
}
