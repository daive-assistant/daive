import { CircleCheck, type LucideIcon, OctagonPause, OctagonX } from "lucide-react"
import { RunMessages, type RunResult, type RunStatus } from "../contracts/index.ts"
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
