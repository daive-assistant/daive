import { useT } from "@daive/sdk/i18n/react"
import { AvatarStack, type Tone, Tooltip } from "@daive/sdk/ui"
import {
  BadgeCheck,
  CircleCheck,
  CircleDashed,
  CirclePlay,
  CircleSlash,
  CircleX,
  Clock,
  Eye,
  GitCompareArrows,
  GitMerge,
  Hourglass,
  LoaderCircle,
  type LucideIcon,
  MessageSquare,
  MessageSquareWarning,
  MessagesSquare,
  PenLine,
} from "lucide-react"
import type { CSSProperties } from "react"
import { GitLabMessages } from "../../messages.ts"
import type { LabelLook, PipelineStatus, Reviewer, StageId } from "../../shared/model.ts"
import { reviewersInOrder } from "../model/list.ts"

/** How a stage looks: its icon, and a tone finer than the one the server gives. */
export interface StageLook {
  readonly icon: LucideIcon
  readonly tone: "ok" | "warn" | "danger" | "neutral" | "info" | "accent"
}

/** How each stage looks: the list's places and filters, a merge request's place on its page. */
export const STAGE_LOOKS: Readonly<Record<StageId, StageLook>> = {
  conflicts: { icon: GitCompareArrows, tone: "danger" },
  pipelineFailed: { icon: CircleX, tone: "danger" },
  threads: { icon: MessageSquareWarning, tone: "warn" },
  ready: { icon: GitMerge, tone: "ok" },
  inProgress: { icon: PenLine, tone: "neutral" },
  awaitingReview: { icon: Hourglass, tone: "warn" },
  inReview: { icon: MessagesSquare, tone: "info" },
  toReview: { icon: Eye, tone: "accent" },
  reviewing: { icon: MessageSquare, tone: "info" },
  approved: { icon: BadgeCheck, tone: "ok" },
}

/** A stage's tone as the UI library draws it (the list's places). */
export const STAGE_TONE: Readonly<Record<StageLook["tone"], Tone>> = {
  ok: "success",
  warn: "waiting",
  danger: "danger",
  neutral: "neutral",
  info: "info",
  accent: "working",
}

/** The text color of a stage's look, on a surface. */
export const STAGE_TEXT: Readonly<Record<StageLook["tone"], string>> = {
  ok: "text-success-dot",
  warn: "text-waiting-dot",
  danger: "text-danger-dot",
  neutral: "text-tertiary",
  info: "text-info-dot",
  accent: "text-accent",
}

/** Each status its own shape, so that it is never told by color alone. */
const PIPELINE_ICONS: Readonly<Record<PipelineStatus, { icon: LucideIcon; className: string }>> = {
  success: { icon: CircleCheck, className: "text-success-dot" },
  failed: { icon: CircleX, className: "text-danger-dot" },
  running: { icon: LoaderCircle, className: "text-info-dot motion-safe:animate-spin" },
  pending: { icon: Clock, className: "text-waiting-dot" },
  manual: { icon: CirclePlay, className: "text-tertiary" },
  canceled: { icon: CircleSlash, className: "text-tertiary" },
  none: { icon: CircleDashed, className: "text-disabled" },
}

/** The shape of a pipeline's status, where only a shape fits (a tab's icon). */
export const pipelineShapeOf = (status: PipelineStatus): LucideIcon => PIPELINE_ICONS[status].icon

/** The tone of a pipeline's status, for an icon drawn elsewhere (a tab's). */
export const pipelineToneClassOf = (status: PipelineStatus): string =>
  PIPELINE_ICONS[status].className

export const PipelineIcon = ({
  status,
  className,
}: {
  readonly status: PipelineStatus
  readonly className?: string
}) => {
  const { icon: Icon, className: look } = PIPELINE_ICONS[status]
  return <Icon aria-hidden className={`size-4 shrink-0 ${look} ${className ?? ""}`} />
}

/** The pipeline's icon, a link to it on GitLab when there is one: a row's leading control. */
export const PipelineLink = ({
  status,
  url,
}: {
  readonly status: PipelineStatus
  readonly url: string | null
}) => {
  const t = useT(GitLabMessages)
  const label = t(`pipeline.${status}`)
  return url === null ? (
    <span role="img" aria-label={label} title={label} className="inline-flex">
      <PipelineIcon status={status} />
    </span>
  ) : (
    <Tooltip content={t("list.pipelineLink", { status: label })}>
      <a
        href={url}
        target="_blank"
        rel="noreferrer noopener"
        aria-label={t("list.pipelineLink", { status: label })}
        className="relative z-[1] -m-1 inline-flex rounded-full p-1 hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
      >
        <PipelineIcon status={status} />
      </a>
    </Tooltip>
  )
}

/**
 * A label in GitLab's colors; the theme's neutral chip when GitLab gave none. On the dark theme
 * its color is toned down (a tinted wash, its text a light shade of it, a ring of it), so that a
 * bright label does not glare on the dark rows and a grey one does not read as disabled.
 */
export const LabelChip = ({
  label,
  size = "sm",
}: {
  readonly label: LabelLook
  readonly size?: "sm" | "md" | undefined
}) => (
  <span
    className={`inline-flex max-w-40 min-w-0 shrink items-center rounded-full font-medium whitespace-nowrap ${
      size === "sm" ? "h-4 px-1.5 text-[10px]" : "h-5 px-2 text-caption"
    } ${
      label.color === ""
        ? "bg-sunken text-secondary ring-1 ring-subtle ring-inset"
        : "bg-(--label) text-(--label-text) dark:bg-[color-mix(in_oklab,var(--label)_24%,transparent)] dark:text-[color-mix(in_oklab,var(--label)_55%,white)] dark:ring-1 dark:ring-[color-mix(in_oklab,var(--label)_50%,transparent)] dark:ring-inset"
    }`}
    // GitLab's own colors, data of the instance: never a color of Daive's.
    style={
      label.color === ""
        ? undefined
        : ({ "--label": label.color, "--label-text": label.textColor } as CSSProperties)
    }
  >
    <span className="truncate">{label.name}</span>
  </span>
)

/** A label's color as a dot, in a control's menu. */
export const LabelDot = ({ color }: { readonly color: string }) => (
  <span
    aria-hidden
    className={`size-2.5 shrink-0 rounded-full ${color === "" ? "bg-neutral-dot" : ""}`}
    style={color === "" ? undefined : { backgroundColor: color }}
  />
)

/** Up to `max` labels, then "+N" whose tooltip lists the rest. */
export const Labels = ({
  shown,
  rest,
  size,
}: {
  readonly shown: ReadonlyArray<LabelLook>
  readonly rest: ReadonlyArray<LabelLook>
  readonly size?: "sm" | "md" | undefined
}) =>
  shown.length === 0 ? null : (
    // In a full line the chips narrow rather than one being cut at the edge.
    <span className="inline-flex max-w-full min-w-0 items-center gap-1 align-middle">
      {shown.map((label) => (
        <LabelChip key={label.name} label={label} size={size} />
      ))}
      {rest.length === 0 ? null : (
        <span title={rest.map((one) => one.name).join(", ")} className="shrink-0 text-tertiary">
          +{rest.length}
        </span>
      )}
    </span>
  )

/** The reviewers' pictures with their verdicts: who holds it back first. */
export const ReviewerStack = ({ reviewers }: { readonly reviewers: ReadonlyArray<Reviewer> }) =>
  reviewers.length === 0 ? null : (
    <AvatarStack
      max={3}
      people={reviewersInOrder(reviewers).map((one) => ({
        name: one.name,
        src: one.avatarUrl ?? undefined,
        ...(one.state === "approved"
          ? { mark: "approved" as const }
          : one.state === "requested_changes"
            ? { mark: "changes" as const }
            : {}),
      }))}
    />
  )
