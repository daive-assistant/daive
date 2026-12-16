import { useT } from "@daive/sdk/i18n/react"
import { Popover, Spinner } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, CircleX, ListX } from "lucide-react"
import { useState } from "react"
import { GitLabMessages } from "../../messages.ts"
import type { PipelineJob } from "../../shared/model.ts"
import { pipelineAtom } from "../data/detail.ts"
import { failedJobsOf } from "../model/detail.ts"

/** A failed job: its icon (amber when it may fail), name, stage and link. */
export const FailedJobLine = ({ job }: { readonly job: PipelineJob }) => {
  const t = useT(GitLabMessages)
  return (
    <li className="flex min-w-0 items-center gap-2 py-1 text-small">
      <CircleX
        aria-hidden
        className={`size-3.5 shrink-0 ${job.allowFailure ? "text-waiting-dot" : "text-danger-dot"}`}
      />
      <span className="truncate font-medium text-primary">{job.name}</span>
      <span className="shrink-0 font-mono text-mono-sm text-tertiary">{job.stage}</span>
      {job.allowFailure ? (
        <span className="shrink-0 text-tertiary">· {t("jobs.mayFail")}</span>
      ) : null}
      {job.url === null ? null : (
        <a
          href={job.url}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={t("jobs.open", { name: job.name })}
          className="ml-auto shrink-0 rounded p-0.5 text-tertiary hover:text-accent"
        >
          <ArrowUpRight aria-hidden className="size-3.5" />
        </a>
      )}
    </li>
  )
}

/** What the popover shows once open: the failed jobs of the head pipeline. */
const FailedJobsBody = ({ reference }: { readonly reference: string }) => {
  const t = useT(GitLabMessages)
  const read = useAtomValue(pipelineAtom(reference))
  if (AsyncResult.isInitial(read)) {
    return (
      <p className="flex items-center gap-2 px-3 py-4 text-small text-secondary">
        <Spinner size={14} />
        {t("jobs.reading")}
      </p>
    )
  }
  if (!AsyncResult.isSuccess(read)) {
    return (
      <p role="alert" className="px-3 py-4 text-small text-danger">
        {t("jobs.failedRead")}
      </p>
    )
  }
  const failed = failedJobsOf(read.value.jobs)
  return (
    <div className="px-3 py-2">
      {!read.value.readable ? (
        <p className="text-small text-waiting">{t("jobs.unreadable")}</p>
      ) : failed.length === 0 ? (
        <p className="text-small text-secondary">{t("jobs.none")}</p>
      ) : (
        <ul className="flex flex-col">
          {failed.map((job) => (
            <FailedJobLine key={job.id} job={job} />
          ))}
        </ul>
      )}
      {read.value.truncated ? (
        <p className="pt-1 text-small text-tertiary">{t("jobs.truncated")}</p>
      ) : null}
      <p className="pt-2 text-small text-tertiary">{t("jobs.onGitLab")}</p>
    </div>
  )
}

/**
 * "Jobs": which jobs of its pipeline failed, read when opened, with the way to each on GitLab.
 * Daive restarts no job.
 */
export const FailedJobsButton = ({
  reference,
  pipelineUrl,
  label,
}: {
  readonly reference: string
  readonly pipelineUrl: string | null
  /** The trigger's words, "Jobs" by default. */
  readonly label?: string
}) => {
  const t = useT(GitLabMessages)
  const [open, setOpen] = useState(false)
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="end"
      className="w-80 p-0"
      aria-label={t("jobs.title")}
      trigger={
        <button
          type="button"
          className="inline-flex h-control-sm items-center gap-1 rounded-md px-2 text-small font-medium text-danger ring-1 ring-danger-line ring-inset hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-focus"
        >
          <ListX aria-hidden className="size-3.5" />
          {label ?? t("jobs.button")}
        </button>
      }
    >
      <div className="flex items-center justify-between gap-2 border-b border-subtle px-3 py-2">
        <span className="text-small font-semibold text-primary">{t("jobs.title")}</span>
        {pipelineUrl === null ? null : (
          <a
            href={pipelineUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 text-small text-secondary hover:text-accent"
          >
            {t("jobs.pipeline")}
            <ArrowUpRight aria-hidden className="size-3" />
          </a>
        )}
      </div>
      {open ? <FailedJobsBody reference={reference} /> : null}
    </Popover>
  )
}
