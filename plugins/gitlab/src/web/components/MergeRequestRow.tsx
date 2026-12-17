import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Avatar, Badge, IconButton, MetaPart, Pill, RelativeTime, Row } from "@daive/sdk/ui"
import { ActionsMenu, hrefOf, NextStepButton } from "@daive/sdk/web"
import { ArrowUpRight, BadgeCheck, GitBranch, GitMerge, MessageSquare } from "lucide-react"
import type { ReactNode } from "react"
import { GitLabMessages } from "../../messages.ts"
import type { MergeRequestItem } from "../../shared/model.ts"
import { mergeRequestRouteOf, referenceOf } from "../../shared/reference.ts"
import {
  isMainline,
  nextStepOf,
  nextToneOf,
  shownLabelsOf,
  targetRefOf,
  withoutDraftPrefix,
} from "../model/list.ts"
import { Labels, PipelineLink, ReviewerStack } from "./looks.tsx"
import { NextStepText } from "./NextStepText.tsx"

/** The tone of the next step's sentence, as text on a surface. */
export const NEXT_TONE_TEXT = {
  danger: "text-danger",
  waiting: "text-waiting",
  success: "text-success",
  neutral: "text-secondary",
} as const

/** A reference, the project in grey and the number lighter; `md` on a page's header. */
export const Reference = ({
  project,
  iid,
  size = "sm",
}: {
  readonly project: string
  readonly iid: number
  readonly size?: "sm" | "md"
}) => (
  <span data-keep className={`shrink-0 font-mono ${size === "md" ? "text-body" : "text-mono-sm"}`}>
    <span className="text-secondary">{project}</span>
    <span className="text-tertiary">!{iid}</span>
  </span>
)

/** The lines a merge request adds and deletes, in green and red ("+120 −30"), and in words. */
export const DiffSize = ({
  stats,
  files,
}: {
  readonly stats: { readonly additions: number; readonly deletions: number }
  readonly files?: string | undefined
}) => {
  const t = useT(GitLabMessages)
  const f = useFormatters()
  const additions = stats.additions
  const deletions = stats.deletions
  const said = t("list.diffStats", { additions, deletions })
  return (
    <span
      data-keep
      title={files === undefined ? said : `${said} · ${files}`}
      className="inline-flex shrink-0 items-center gap-1 tabular-nums"
    >
      <span aria-hidden className="text-success">
        +{f.number(additions)}
      </span>
      <span aria-hidden className="text-danger">
        −{f.number(deletions)}
      </span>
      <span className="sr-only">{said}</span>
    </span>
  )
}

/**
 * A merge request in the list: its pipeline's icon, its title with what Daive does on it and its
 * pills; the author (others' only), the reference, what comes next in its tone, the diff's size and
 * files, the branch and the labels. On the right, in columns that line up from row to row: its
 * unresolved threads, the approval, the reviewers and the time; then, outside the row's link, the
 * action recommended at its stage, the menu of its actions and the link to GitLab. Nothing here
 * writes to GitLab: an action only opens the launch dialog.
 */
export const MergeRequestRow = ({
  item,
  readyLabel,
  activity,
  shownLabels = [],
}: {
  readonly item: MergeRequestItem
  readonly readyLabel: string
  /** What Daive does on it now (the host's `ActivityBadge`), after the title. */
  readonly activity: ReactNode
  /** Labels the controls ask for: shown even when the row would hide them (the ready label). */
  readonly shownLabels?: ReadonlyArray<string>
}) => {
  const t = useT(GitLabMessages)
  const mr = item.mergeRequest
  const target = targetRefOf(mr)
  const extras = mr.extras
  const next = nextStepOf(item, readyLabel)
  const mine = mr.role === "mine"
  const labels = shownLabelsOf(extras.labels, readyLabel, 3, shownLabels)
  const title = withoutDraftPrefix(mr.title)
  const updatedAt = Date.parse(mr.updatedAt)
  const files =
    extras.changesCount === null
      ? undefined
      : extras.changesMore
        ? t("list.filesMore", { count: extras.changesCount })
        : t("list.files", { count: extras.changesCount })
  return (
    <Row
      href={hrefOf(mergeRequestRouteOf(referenceOf(mr)))}
      titleHint={title}
      leading={<PipelineLink status={mr.pipeline} url={mr.pipelineUrl} />}
      title={title}
      badges={
        <>
          {activity}
          {mr.draft ? <Pill>{t("badge.draft")}</Pill> : null}
          {mr.hasConflicts ? <Badge tone="danger">{t("badge.conflict")}</Badge> : null}
        </>
      }
      meta={[
        mine ? null : (
          <span key="author" className="inline-flex items-center gap-1.5">
            <Avatar
              name={extras.author.name}
              src={extras.author.avatarUrl ?? undefined}
              size="sm"
              labelled={false}
            />
            <span className="font-medium text-secondary">{extras.author.name}</span>
          </span>
        ),
        <Reference key="ref" project={mr.project} iid={mr.iid} />,
        // Into another branch than its project's default (a release, a hotfix): said at once.
        mr.defaultBranch === null || isMainline(mr) ? null : (
          <span
            key="target"
            data-keep
            title={t("list.notMainline", { target: mr.targetBranch })}
            className="inline-flex min-w-0 items-center gap-1 font-mono text-mono-sm text-waiting"
          >
            <GitMerge aria-hidden className="size-3 shrink-0" />
            <span aria-hidden className="truncate">
              {mr.targetBranch}
            </span>
            <span className="sr-only">{t("list.notMainline", { target: mr.targetBranch })}</span>
          </span>
        ),
        next === null ? null : (
          <span key="next" data-hold className={`font-medium ${NEXT_TONE_TEXT[nextToneOf(next)]}`}>
            <NextStepText step={next} />
          </span>
        ),
        extras.diffStats === null ? null : (
          <DiffSize key="size" stats={extras.diffStats} files={files} />
        ),
        files === undefined ? null : (
          <MetaPart key="files" from="lg">
            {files}
          </MetaPart>
        ),
        <MetaPart key="branch" from="lg">
          <span
            className="inline-flex min-w-0 items-center gap-1 font-mono text-mono-sm"
            title={t("list.branches", { source: mr.sourceBranch, target: mr.targetBranch })}
          >
            <GitBranch aria-hidden className="size-3 shrink-0 text-tertiary" />
            <span className="truncate">{mr.sourceBranch}</span>
          </span>
        </MetaPart>,
        labels.shown.length === 0 ? null : (
          <MetaPart key="labels" from="xl">
            <Labels shown={labels.shown} rest={labels.rest} />
          </MetaPart>
        ),
      ]}
      trailing={
        <>
          {/*
           * Slots of a fixed width, so that the columns line up from row to row, where the row
           * has room for them (measured on the list: the views' column takes some of the page).
           */}
          <span className="flex justify-end @4xl/list:w-11">
            {mr.unresolvedThreads > 0 ? (
              <span
                title={t("list.threads", { count: mr.unresolvedThreads })}
                className="inline-flex h-control-sm items-center gap-1 px-1.5 text-small font-medium text-waiting tabular-nums"
              >
                <MessageSquare aria-hidden className="size-3.5" />
                <span aria-hidden>{mr.unresolvedThreads}</span>
                <span className="sr-only">
                  {t("list.threads", { count: mr.unresolvedThreads })}
                </span>
              </span>
            ) : null}
          </span>
          <span className="hidden w-4 justify-center @xl/list:flex">
            {mr.approved ? (
              <span role="img" aria-label={t("badge.approved")} title={t("badge.approved")}>
                <BadgeCheck aria-hidden className="size-4 text-success-dot" />
              </span>
            ) : null}
          </span>
          <span className="hidden w-[3.75rem] justify-end @xl/list:flex">
            {mine ? <ReviewerStack reviewers={extras.reviewers} /> : null}
          </span>
          <span className="hidden min-w-[4.5rem] text-right text-small whitespace-nowrap text-secondary @xl/list:inline @5xl/list:w-28">
            {Number.isNaN(updatedAt) ? null : <RelativeTime at={updatedAt} />}
          </span>
        </>
      }
      controls={
        <>
          <NextStepButton target={target} />
          <ActionsMenu targets={[target]} align="end" />
          <IconButton
            icon={ArrowUpRight}
            label={t("list.openInGitLab")}
            href={mr.url}
            target="_blank"
            variant="ghost"
            size="sm"
            className="text-tertiary hover:text-accent"
          />
        </>
      }
    />
  )
}
