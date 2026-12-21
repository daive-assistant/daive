import {
  CircleCheck,
  type LucideIcon,
  OctagonPause,
  OctagonX,
  ShieldCheck,
  ShieldExclamationPoint,
  ShieldX,
} from "lucide-react"
import {
  type Checked,
  ChecksMessages,
  RunMessages,
  type RunResult,
  type RunStatus,
  type Text,
} from "../contracts/index.ts"
import { useText } from "../i18n/react.tsx"
import { StatusBadge } from "../ui/index.ts"
import { VERDICT_LOOK } from "./runLook.ts"
import { StateMark } from "./StateMark.tsx"
import { markWordOf, runMarkOf, WORK_LOOK } from "./workLook.ts"

/** What a run's status is shown from. */
interface RunStatusProps {
  readonly status: RunStatus
  readonly abandoning?: boolean
  /** `waitingForMe`: a waiting run that waits on the world says "Waiting". */
  readonly forMe?: boolean
  /** `Run.paused`: an interrupted run I paused waits, it was not cut. */
  readonly paused?: boolean
  /** The icon does not turn: something else on the page already does. */
  readonly still?: boolean
}

const markOf = ({ status, abandoning, forMe, paused }: RunStatusProps) =>
  runMarkOf({
    status,
    ...(abandoning === undefined ? {} : { abandoning }),
    ...(forMe === undefined ? {} : { waitingForMe: forMe }),
    ...(paused === undefined ? {} : { paused }),
  })

/**
 * A run's status as the leading icon of a row (`StateMark`): the icon alone, its word in the
 * tooltip; "Abandoning" while it abandons.
 */
export const RunStatusIcon = (props: RunStatusProps) => (
  <StateMark {...markOf(props)} iconOnly still={props.still} />
)

/** A run's line (`StateMark`): the status icon and its word, in its tone. */
export const RunStatusWord = (props: RunStatusProps) => (
  <StateMark {...markOf(props)} still={props.still} />
)

/**
 * A run's status as a pill, the same in the app and every plugin: the tone, icon and word of its
 * state (`WORK_LOOK`), never a color alone; a working one turns. "Abandoning" while it abandons.
 */
export const RunStatusBadge = ({
  iconOnly,
  ...props
}: RunStatusProps & { readonly iconOnly?: boolean }) => {
  const text = useText()
  const mark = markOf(props)
  const look = WORK_LOOK[mark.state]
  return (
    <StatusBadge
      tone={look.tone}
      icon={mark.icon ?? look.icon}
      label={text(markWordOf(mark))}
      spinning={mark.state === "working" && mark.icon === undefined && props.still !== true}
      iconOnly={iconOnly}
    />
  )
}

const VERDICT_ICON: Readonly<Record<RunResult["verdict"], LucideIcon>> = {
  ok: CircleCheck,
  blocked: OctagonPause,
  failed: OctagonX,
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

/** What a run's line says of its checks: its word, its sentence, its tone and its icon. */
export interface CheckMarkLook {
  readonly state: "passed" | "repaired" | "flaky" | "unsettled" | "failed"
  readonly tone: "success" | "warning" | "danger"
  readonly icon: LucideIcon
  readonly word: Text
  readonly hint: Text
}

/**
 * The mark of a run's checks (`RunSummary.checked`) on its line: `Checked`, `Repaired`, `Flaky`,
 * `Unsettled` or `Check failed`. Nothing while they run or are repaired (its status says it), nor
 * when they were skipped: an absence of proof takes no room in a list.
 */
export const checkMarkOf = (checked: Checked | null): CheckMarkLook | null => {
  const t = ChecksMessages.text
  switch (checked?.state) {
    case "passed":
    case "repaired":
      return {
        state: checked.state,
        tone: "success",
        icon: ShieldCheck,
        word: t(`mark.${checked.state}`),
        hint: t(`mark.${checked.state}Hint`),
      }
    case "flaky":
    case "unsettled":
      return {
        state: checked.state,
        tone: "warning",
        icon: ShieldExclamationPoint,
        word: t(`mark.${checked.state}`),
        hint: t(`mark.${checked.state}Hint`),
      }
    case "failed":
      return {
        state: "failed",
        tone: "danger",
        icon: ShieldX,
        word: t("mark.failed"),
        hint: t("mark.failedHint"),
      }
    default:
      return null
  }
}

/**
 * The compact mark of a run's checks, beside its verdict on its line: its icon and its word, never
 * its color alone; nothing for what `checkMarkOf` keeps quiet about. Where a run shows it, it
 * shows no other mark of what Daive saw.
 */
export const CheckMark = ({ checked }: { readonly checked: Checked | null }) => {
  const text = useText()
  const look = checkMarkOf(checked)
  if (look === null) return null
  return (
    <span data-check-mark={look.state} className="inline-flex">
      <StatusBadge
        tone={look.tone}
        icon={look.icon}
        label={text(look.word)}
        hint={text(look.hint)}
      />
    </span>
  )
}
