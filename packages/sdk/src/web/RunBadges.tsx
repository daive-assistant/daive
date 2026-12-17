import {
  CircleCheck,
  CirclePause,
  CircleSlash,
  CircleX,
  Clock,
  LoaderCircle,
  type LucideIcon,
  OctagonPause,
  OctagonX,
  ShieldQuestionMark,
} from "lucide-react"
import { RunMessages, type RunResult, type RunStatus } from "../contracts/index.ts"
import { useText } from "../i18n/react.tsx"
import { StatusBadge, Tooltip } from "../ui/index.ts"
import { type RunIcon, runLookOf, VERDICT_LOOK } from "./runLook.ts"

/** The status icons: a violet spinner, an orange shield that asks, a green check, by name. */
export const RUN_ICONS: Readonly<Record<RunIcon, LucideIcon>> = {
  clock: Clock,
  loader: LoaderCircle,
  hand: ShieldQuestionMark,
  check: CircleCheck,
  x: CircleX,
  ban: CircleSlash,
  pause: CirclePause,
}

/** The color of each status icon: the word says it too, never the color alone. */
const ICON_TONE: Readonly<Record<RunStatus, string>> = {
  queued: "text-tertiary",
  preparing: "text-working",
  running: "text-working",
  waiting: "text-waiting",
  succeeded: "text-success",
  failed: "text-danger",
  cancelled: "text-tertiary",
  interrupted: "text-waiting",
}

/**
 * A run's status as the leading icon of a row: the icon alone, its word in the tooltip;
 * "Abandoning" while it abandons.
 */
export const RunStatusIcon = ({
  status,
  abandoning = false,
  forMe,
}: {
  readonly status: RunStatus
  readonly abandoning?: boolean
  /** `waitingForMe`: a waiting run that waits on the world says "Waiting". */
  readonly forMe?: boolean
}) => {
  const text = useText()
  const look = runLookOf({
    status,
    abandoning,
    ...(forMe === undefined ? {} : { waitingForMe: forMe }),
  })
  const Icon = RUN_ICONS[look.icon]
  const label = text(look.label)
  return (
    <Tooltip content={label}>
      <span role="img" aria-label={label} className="inline-flex">
        <Icon
          aria-hidden
          className={`size-4 ${ICON_TONE[status]} ${look.icon === "loader" ? "motion-safe:animate-spin" : ""}`}
        />
      </span>
    </Tooltip>
  )
}

/** A run's line: the status icon and its word, in its tone. */
export const RunStatusWord = ({
  status,
  abandoning = false,
  forMe,
}: {
  readonly status: RunStatus
  readonly abandoning?: boolean
  /** `waitingForMe`: a waiting run that waits on the world says "Waiting". */
  readonly forMe?: boolean
}) => {
  const text = useText()
  const look = runLookOf({
    status,
    abandoning,
    ...(forMe === undefined ? {} : { waitingForMe: forMe }),
  })
  const Icon = RUN_ICONS[look.icon]
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-small font-medium ${ICON_TONE[status]}`}
    >
      <Icon
        aria-hidden
        className={`size-3.5 ${look.icon === "loader" ? "motion-safe:animate-spin" : ""}`}
      />
      <span className="text-primary">{text(look.label)}</span>
    </span>
  )
}

const VERDICT_ICON: Readonly<Record<RunResult["verdict"], LucideIcon>> = {
  ok: CircleCheck,
  blocked: OctagonPause,
  failed: OctagonX,
}

/**
 * A run's status, the same in the app and every plugin: tone, icon and words, never a color
 * alone; a working one turns. "Abandoning" while it abandons.
 */
export const RunStatusBadge = ({
  status,
  abandoning = false,
  forMe,
  iconOnly,
}: {
  readonly status: RunStatus
  readonly abandoning?: boolean
  /** `waitingForMe`: a waiting run that waits on the world says "Waiting". */
  readonly forMe?: boolean
  readonly iconOnly?: boolean
}) => {
  const text = useText()
  const look = runLookOf({
    status,
    abandoning,
    ...(forMe === undefined ? {} : { waitingForMe: forMe }),
  })
  return (
    <StatusBadge
      tone={look.tone}
      icon={RUN_ICONS[look.icon]}
      label={text(look.label)}
      spinning={look.icon === "loader"}
      iconOnly={iconOnly}
    />
  )
}

/**
 * The verdict of a run: never shown as verified when Claude declared it (`byClaude`, a run with
 * sessions); a kind that decides it itself (`byClaude` false) says nothing more.
 */
export const VerdictBadge = ({
  verdict,
  byClaude = true,
}: {
  readonly verdict: RunResult["verdict"]
  readonly byClaude?: boolean
}) => {
  const text = useText()
  const look = VERDICT_LOOK[verdict]
  return (
    <StatusBadge
      tone={look.tone}
      icon={VERDICT_ICON[verdict]}
      label={text(look.label)}
      hint={byClaude ? text(RunMessages.text("verdictHint")) : undefined}
    />
  )
}
