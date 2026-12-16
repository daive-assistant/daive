import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  CopyButton,
  Duration,
  EmptyState,
  ErrorState,
  RelativeTime,
  SkeletonRow,
} from "@daive/sdk/ui"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowUpRight,
  CircleCheck,
  CircleDashed,
  CirclePlay,
  CircleSlash,
  CircleX,
  Clock,
  GitCommitHorizontal,
  LoaderCircle,
  type LucideIcon,
  ShieldAlert,
  TriangleAlert,
  Workflow,
} from "lucide-react"
import { GitLabMessages } from "../../messages.ts"
import type { PipelineJob, PipelineStatus } from "../../shared/model.ts"
import { commitsAtom, pipelineAtom } from "../data/detail.ts"
import {
  commitsByDay,
  type JobState,
  jobStateOf,
  jobSummaryOf,
  jobsByStage,
  readFailureOf,
} from "../model/detail.ts"
import { FailedJobsButton } from "./FailedJobs.tsx"

/** Each status of a pipeline its own shape, so that it is never told by color alone. */
const PIPELINE_LOOKS: Readonly<Record<PipelineStatus, { icon: LucideIcon; className: string }>> = {
  success: { icon: CircleCheck, className: "text-success-dot" },
  failed: { icon: CircleX, className: "text-danger-dot" },
  running: { icon: LoaderCircle, className: "text-info-dot motion-safe:animate-spin" },
  pending: { icon: Clock, className: "text-waiting-dot" },
  manual: { icon: CirclePlay, className: "text-tertiary" },
  canceled: { icon: CircleSlash, className: "text-tertiary" },
  none: { icon: CircleDashed, className: "text-disabled" },
}

/** The shape of a pipeline's status, where only a shape fits (a tab's icon). */
export const pipelineShapeOf = (status: PipelineStatus): LucideIcon => PIPELINE_LOOKS[status].icon

/** The tone of a pipeline's status, for an icon drawn elsewhere (a tab's). */
export const pipelineToneClassOf = (status: PipelineStatus): string =>
  PIPELINE_LOOKS[status].className

/** A pipeline's status as its icon; its words beside it or in a label say it. */
export const PipelineIcon = ({
  status,
  className,
}: {
  readonly status: PipelineStatus
  readonly className?: string
}) => {
  const { icon: Icon, className: look } = PIPELINE_LOOKS[status]
  return <Icon aria-hidden className={`size-4 shrink-0 ${look} ${className ?? ""}`} />
}

const JOB_LOOKS: Readonly<
  Record<JobState, { readonly icon: LucideIcon; readonly className: string }>
> = {
  success: { icon: CircleCheck, className: "text-success-dot" },
  failed: { icon: CircleX, className: "text-danger-dot" },
  allowedFailure: { icon: TriangleAlert, className: "text-waiting-dot" },
  running: { icon: LoaderCircle, className: "text-info-dot motion-safe:animate-spin" },
  skipped: { icon: CircleSlash, className: "text-tertiary" },
  other: { icon: CircleSlash, className: "text-tertiary" },
}

const Loading = () => (
  <div className="flex flex-col gap-2">
    <SkeletonRow />
    <SkeletonRow />
    <SkeletonRow />
  </div>
)

const JobLine = ({ job }: { readonly job: PipelineJob }) => {
  const t = useT(GitLabMessages)
  const state = jobStateOf(job)
  const look = JOB_LOOKS[state]
  const body = (
    <>
      <look.icon aria-hidden className={`size-4 shrink-0 ${look.className}`} />
      {/* "may fail" under the name: never squeezed against the duration. */}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body text-primary">{job.name}</span>
        {state === "allowedFailure" ? (
          <span className="text-small text-waiting">{t("jobs.mayFail")}</span>
        ) : null}
      </span>
      {job.duration === null ? null : (
        <span className="shrink-0 text-small text-tertiary">
          <Duration ms={job.duration * 1000} />
        </span>
      )}
      {job.url === null ? null : (
        <ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      )}
    </>
  )
  const label = `${job.name}, ${t(`job.${state}`)}`
  return (
    <li>
      {job.url === null ? (
        <div className="flex items-center gap-2 rounded-md px-2 py-1.5">
          {body}
          <span className="sr-only">{t(`job.${state}`)}</span>
        </div>
      ) : (
        <a
          href={job.url}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={label}
          className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
        >
          {body}
        </a>
      )}
    </li>
  )
}

/**
 * The Pipeline tab: the head pipeline in a card (status, when, how long, the failed jobs),
 * then its jobs by stage. Read when opened; Daive starts or restarts nothing.
 */
export const PipelineTab = ({ reference }: { readonly reference: string }) => {
  const t = useT(GitLabMessages)
  const atom = pipelineAtom(reference)
  const read = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  if (AsyncResult.isInitial(read)) return <Loading />
  if (AsyncResult.isFailure(read)) {
    return (
      <ErrorState
        size="section"
        title={t("pipelineTab.failed")}
        message={<TextView text={readFailureOf(read.cause).message} />}
        onRetry={refresh}
      />
    )
  }
  const { pipeline, jobs, truncated, readable } = read.value
  if (pipeline === null) {
    return <EmptyState size="section" icon={Workflow} title={t("pipelineTab.none")} />
  }
  const summary = jobSummaryOf(jobs)
  const stages = jobsByStage(jobs)
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3 rounded-xl border border-default bg-raised p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <PipelineIcon status={pipeline.status} className="size-5" />
          <h2 className="text-heading text-primary">{t(`pipeline.${pipeline.status}`)}</h2>
          <span className="font-mono text-mono-sm text-tertiary">
            #{pipeline.iid ?? pipeline.id}
          </span>
          {pipeline.url === null ? null : (
            <Button
              variant="secondary"
              size="sm"
              iconEnd={ArrowUpRight}
              href={pipeline.url}
              target="_blank"
              rel="noreferrer noopener"
              className="ml-auto"
            >
              {t("page.openOnGitLab")}
            </Button>
          )}
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-secondary">
          {pipeline.createdAt === null ? null : (
            <span>
              {t("pipelineTab.started")} <RelativeTime at={Date.parse(pipeline.createdAt)} />
            </span>
          )}
          {pipeline.duration === null ? null : (
            <>
              <span aria-hidden className="text-disabled">
                ·
              </span>
              <span>
                {t("pipelineTab.took")} <Duration ms={pipeline.duration * 1000} />
              </span>
            </>
          )}
          {pipeline.sha === null ? null : (
            <>
              <span aria-hidden className="text-disabled">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-mono-sm">
                {pipeline.sha.slice(0, 8)}
                <CopyButton value={pipeline.sha} label={t("aside.copySha")} size="sm" />
              </span>
            </>
          )}
        </p>
        {readable && jobs.length > 0 ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small">
            <span className="inline-flex items-center gap-1 text-success">
              <CircleCheck aria-hidden className="size-3.5" />
              {t("pipelineTab.passed", { count: summary.success })}
            </span>
            {summary.failed === 0 ? null : (
              <span className="inline-flex items-center gap-1 text-danger">
                <CircleX aria-hidden className="size-3.5" />
                {t("pipelineTab.failedJobs", { count: summary.failed })}
              </span>
            )}
            {summary.allowedFailure === 0 ? null : (
              <span className="inline-flex items-center gap-1 text-waiting">
                <TriangleAlert aria-hidden className="size-3.5" />
                {t("pipelineTab.allowed", { count: summary.allowedFailure })}
              </span>
            )}
            {summary.running === 0 ? null : (
              <span className="inline-flex items-center gap-1 text-info">
                <LoaderCircle aria-hidden className="size-3.5" />
                {t("pipelineTab.running", { count: summary.running })}
              </span>
            )}
            {summary.skipped === 0 ? null : (
              <span className="text-tertiary">
                {t("pipelineTab.skipped", { count: summary.skipped })}
              </span>
            )}
            {summary.failed + summary.allowedFailure === 0 ? null : (
              <span className="ml-auto">
                <FailedJobsButton
                  reference={reference}
                  pipelineUrl={pipeline.url}
                  label={t("pipelineTab.diagnose")}
                />
              </span>
            )}
          </p>
        ) : null}
        {pipeline.yamlErrors === null ? null : (
          <p className="text-small text-danger">{t("pipelineTab.yaml")}</p>
        )}
      </section>
      {!readable ? (
        <p className="flex items-start gap-2 rounded-lg bg-waiting-soft px-3 py-2 text-small text-waiting ring-1 ring-waiting-line ring-inset">
          <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t("jobs.unreadable")}
        </p>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(16rem,1fr))]">
          {stages.map((stage) => {
            const look = JOB_LOOKS[stage.state]
            return (
              <section
                key={stage.name}
                aria-label={stage.name}
                className="flex flex-col gap-1 rounded-xl border border-default bg-raised p-2"
              >
                <h3 className="flex items-center gap-2 px-2 py-1 text-small font-semibold text-secondary uppercase tracking-wide">
                  <look.icon aria-hidden className={`size-3.5 ${look.className}`} />
                  {stage.name}
                  <span className="ml-auto font-normal text-tertiary">{stage.jobs.length}</span>
                </h3>
                <ul className="flex flex-col">
                  {stage.jobs.map((job) => (
                    <JobLine key={job.id} job={job} />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
      {truncated ? <p className="text-small text-tertiary">{t("jobs.truncated")}</p> : null}
    </div>
  )
}

/** The Commits tab: by day, each its title, author, time and short SHA to copy. */
export const CommitsTab = ({ reference }: { readonly reference: string }) => {
  const t = useT(GitLabMessages)
  const atom = commitsAtom(reference)
  const read = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  if (AsyncResult.isInitial(read)) return <Loading />
  if (AsyncResult.isFailure(read)) {
    return (
      <ErrorState
        size="section"
        title={t("commitsTab.failed")}
        message={<TextView text={readFailureOf(read.cause).message} />}
        onRetry={refresh}
      />
    )
  }
  const groups = commitsByDay(read.value.commits)
  if (groups.length === 0) {
    return <EmptyState size="section" icon={GitCommitHorizontal} title={t("commitsTab.none")} />
  }
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <section key={group.day} className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-small font-medium text-secondary">
            <GitCommitHorizontal aria-hidden className="size-4 text-tertiary" />
            {group.day === "" ? t("commitsTab.undated") : <DayLabel day={group.day} />}
          </h2>
          <ul className="divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised">
            {group.commits.map((commit) => (
              <li key={commit.sha} className="flex items-center gap-3 px-4 py-2.5">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body text-primary">{commit.title}</span>
                  <span className="text-small text-tertiary">
                    {commit.authorName} · <RelativeTime at={Date.parse(commit.authoredAt)} />
                  </span>
                </div>
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-sunken pl-1.5 font-mono text-mono-sm text-secondary ring-1 ring-subtle ring-inset">
                  {commit.shortId}
                  <CopyButton value={commit.sha} label={t("aside.copySha")} size="sm" />
                </span>
                {commit.url === null ? null : (
                  <a
                    href={commit.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    aria-label={t("commitsTab.open", { sha: commit.shortId })}
                    className="shrink-0 rounded p-1 text-tertiary hover:text-accent"
                  >
                    <ArrowUpRight aria-hidden className="size-3.5" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {read.value.more === 0 ? null : (
        <p className="text-small text-tertiary">
          {t("commitsTab.more", { count: read.value.more })}
        </p>
      )}
    </div>
  )
}

/** A day, `YYYY-MM-DD`, in the reader's words. */
const DayLabel = ({ day }: { readonly day: string }) => {
  const f = useFormatters()
  const [y, m, d] = day.split("-").map(Number)
  return <>{f.date(new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime(), Date.now())}</>
}
