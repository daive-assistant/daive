import { useT } from "@daive/sdk/i18n/react"
import { AvatarStack, DaiveLoader, type Tone, Tooltip } from "@daive/sdk/ui"
import {
  BadgeCheck,
  Ban,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleMinus,
  CircleSlash,
  CircleX,
  Clock,
  Eye,
  GitCompareArrows,
  GitMerge,
  GitPullRequestArrow,
  Hourglass,
  type LucideIcon,
  MessageCircleWarning,
  MessageSquare,
  MessageSquareWarning,
  MessagesSquare,
  PenLine,
  TriangleAlert,
} from "lucide-react"
import type { CSSProperties } from "react"
import { GitHubMessages } from "../../messages.ts"
import type {
  Check,
  ChecksStatus,
  IssueStageId,
  LabelLook,
  Reviewer,
  StageId,
} from "../../shared/model.ts"
import { reviewersInOrder } from "../model/list.ts"

/** How a stage looks: its icon, and a tone finer than the one the server gives. */
export interface StageLook {
  readonly icon: LucideIcon
  readonly tone: "ok" | "warn" | "danger" | "neutral" | "info" | "accent"
}

/** How each stage looks: the list's places and filters, a pull request's place on its page. */
export const STAGE_LOOKS: Readonly<Record<StageId, StageLook>> = {
  conflicts: { icon: GitCompareArrows, tone: "danger" },
  checksFailed: { icon: CircleX, tone: "danger" },
  changesRequested: { icon: MessageCircleWarning, tone: "warn" },
  threads: { icon: MessageSquareWarning, tone: "warn" },
  ready: { icon: GitMerge, tone: "ok" },
  draft: { icon: PenLine, tone: "neutral" },
  awaitingReview: { icon: Hourglass, tone: "warn" },
  inReview: { icon: MessagesSquare, tone: "info" },
  toReview: { icon: Eye, tone: "accent" },
  reviewing: { icon: MessageSquare, tone: "info" },
  approved: { icon: BadgeCheck, tone: "ok" },
}

/** How each stage of an issue looks. */
export const ISSUE_STAGE_LOOKS: Readonly<Record<IssueStageId, StageLook>> = {
  blocked: { icon: Ban, tone: "warn" },
  todo: { icon: CircleDot, tone: "neutral" },
  inProgress: { icon: GitPullRequestArrow, tone: "info" },
  closed: { icon: CircleCheck, tone: "accent" },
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

/** How a status is drawn: its shape, and the tone of its shape. */
interface StatusLook {
  readonly icon: LucideIcon
  readonly className: string
}

const RUNNING: StatusLook = {
  icon: DaiveLoader,
  className: "text-info-dot motion-safe:animate-rock",
}

/** What the checks say together: each status its own shape, never told by color alone. */
const CHECKS_LOOKS: Readonly<Record<ChecksStatus, StatusLook>> = {
  success: { icon: CircleCheck, className: "text-success-dot" },
  failed: { icon: CircleX, className: "text-danger-dot" },
  running: RUNNING,
  none: { icon: CircleDashed, className: "text-disabled" },
}

/** The shape of what the checks say, where only a shape fits (a tab's icon). */
export const checksShapeOf = (status: ChecksStatus): LucideIcon => CHECKS_LOOKS[status].icon

/** Its tone, for an icon drawn elsewhere (a tab's). */
export const checksToneClassOf = (status: ChecksStatus): string => CHECKS_LOOKS[status].className

export const ChecksIcon = ({
  status,
  className,
}: {
  readonly status: ChecksStatus
  readonly className?: string
}) => {
  const { icon: Icon, className: look } = CHECKS_LOOKS[status]
  return <Icon aria-hidden className={`size-4 shrink-0 ${look} ${className ?? ""}`} />
}

/** One check: an optional one that failed warns, it holds nothing back. */
const CHECK_LOOKS: Readonly<Record<Check["status"], StatusLook>> = {
  success: CHECKS_LOOKS.success,
  failed: CHECKS_LOOKS.failed,
  running: RUNNING,
  pending: { icon: Clock, className: "text-waiting-dot" },
  skipped: { icon: CircleSlash, className: "text-tertiary" },
  neutral: { icon: CircleMinus, className: "text-tertiary" },
  canceled: { icon: CircleSlash, className: "text-tertiary" },
}

const FAILED_OPTIONAL: StatusLook = { icon: TriangleAlert, className: "text-waiting-dot" }

export const CheckIcon = ({
  check,
  holds,
}: {
  readonly check: Pick<Check, "status">
  /** It holds the pull request back when it fails (`holdsBack`). */
  readonly holds: boolean
}) => {
  const look = check.status === "failed" && !holds ? FAILED_OPTIONAL : CHECK_LOOKS[check.status]
  return <look.icon aria-hidden className={`size-4 shrink-0 ${look.className}`} />
}

/** The icon of its checks, a link to them on GitHub: a row's leading control. */
export const ChecksLink = ({
  status,
  url,
}: {
  readonly status: ChecksStatus
  readonly url: string
}) => {
  const t = useT(GitHubMessages)
  const label = t("list.checksLink", { status: t(`checks.${status}`) })
  return (
    <Tooltip content={label}>
      <a
        href={url}
        target="_blank"
        rel="noreferrer noopener"
        aria-label={label}
        className="relative z-[1] -m-1 inline-flex rounded-full p-1 hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
      >
        <ChecksIcon status={status} />
      </a>
    </Tooltip>
  )
}

/**
 * A label in GitHub's colors; the theme's neutral chip when GitHub gave none. On the dark theme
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
    // GitHub's own colors, data of the instance: never a color of Daive's.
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
