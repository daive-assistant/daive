import {
  DEFAULT_LATE,
  parseSubjectKey,
  type Refused,
  type Text,
  upcoming,
  whenText,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, StatusBadge } from "@daive/sdk/ui"
import {
  failureTextOf,
  hrefOf,
  isConnectionLost,
  navigate,
  type ToolCardProps,
  useHost,
  useLaunch,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option, Predicate, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CalendarClock, Check, SquarePen } from "lucide-react"
import { useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import { runsAnywhere } from "../../shared/actions.ts"
import { NEW_SESSION, textOf } from "../../shared/document.ts"
import { ProposeScheduleInput } from "../../shared/plugin.ts"
import { newRoute, scheduleRoute } from "../../shared/routes.ts"
import { createScheduleAtom, schedulesAtom } from "../data/atoms.ts"
import { documentOf, proposalOf, sentenceOfProposal } from "../model/proposal.ts"
import { startLineOf } from "../model/startLine.ts"
import { volumeOf } from "../model/volume.ts"
import { LastWeek, MissedLine } from "./LastWeek.tsx"
import { useScheduleWorld } from "./world.ts"

/** How many next times the card says. */
const NEXT_TIMES = 3

const decodeInput = Schema.decodeUnknownOption(ProposeScheduleInput)

/** The refusal in `cause`, when it is one. */
const refusalOf = (cause: Cause.Cause<unknown>): Refused | null => {
  const error = Cause.squash(cause)
  return Predicate.isTagged(error, "Refused") ? (error as Refused) : null
}

/**
 * Claude's proposal of a schedule, in the conversation: the schedule as the page would read it
 * (when, what, where), its next times and the week it would have had, with `Create` and `Open`
 * (`Launch at…` for a single time). Nothing exists until I click `Create`: `Open` brings the
 * sentence to the schedules' page, to read and change.
 */
export const ProposalCard = ({ use }: ToolCardProps) => {
  const t = useT(ScheduleMessages)
  const say = useText()
  const f = useFormatters()
  const host = useHost()
  const launch = useLaunch()
  const world = useScheduleWorld()
  const schedules = useAtomValue(schedulesAtom)
  const create = useAtomSet(createScheduleAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Text | null>(null)
  const [created, setCreated] = useState<string | null>(null)

  const input = Option.getOrNull(decodeInput(use.input))
  if (input === null) return <p className="text-small text-secondary">{t("proposal.unreadable")}</p>

  const labelOf = (one: { readonly label: Text }) => say(one.label)
  const proposal = proposalOf(input, {
    launchables: world.launchables,
    workspaces: world.workspaces,
    labelOf,
    now: world.now,
    zone: world.zone,
  })
  const { when, label, action, workspace } = proposal
  const document = documentOf(proposal)
  const placed = workspace !== null || runsAnywhere(proposal.launchable)
  const once = when?._tag === "Once" ? when : null
  const start = startLineOf(action, world.kindOf(action), when, world.zone)
  const subject = parseSubjectKey(action)
  const canLaunch = once !== null && subject !== null && proposal.launchable != null && placed
  const canCreate = document !== null && !start.blocks && !pending
  // Already a file as proposed: made from this card, or by a card before it.
  const twin = AsyncResult.isSuccess(schedules)
    ? schedules.value.find(
        (entry) =>
          entry.document !== null &&
          document !== null &&
          textOf(entry.document) === textOf(document),
      )
    : undefined
  const savedName = created ?? twin?.name ?? null

  const whenWords =
    when === null
      ? t("sentence.noWhen")
      : `${say(whenText(when))}${proposal.assumedTime ? ` (${t("sentence.assumed", { time: "09:00" })})` : ""}`
  const message = typeof proposal.inputs.message === "string" ? proposal.inputs.message : ""
  const actionWords =
    action === NEW_SESSION
      ? message === ""
        ? t("proposal.nothingYet")
        : t("sentence.newSession", { message })
      : proposal.launchable != null
        ? labelOf(proposal.launchable)
        : action
  const next =
    when === null || once !== null ? [] : upcoming(when, world.now, NEXT_TIMES, world.zone)
  const late = DEFAULT_LATE
  const problems: ReadonlyArray<Text> = [
    ...(when === null ? [ScheduleMessages.text("start.noWhen")] : []),
    ...(proposal.unknownAction === null
      ? []
      : [ScheduleMessages.text("proposal.unknownAction", { action: proposal.unknownAction })]),
    ...(proposal.unknownWorkspace === null
      ? []
      : [
          ScheduleMessages.text("proposal.unknownWorkspace", {
            workspace: proposal.unknownWorkspace,
          }),
        ]),
  ]

  const open = () => navigate(newRoute({ say: sentenceOfProposal(input, proposal, labelOf) }))

  const onCreate = async () => {
    if (document === null) return
    setPending(true)
    setFailure(null)
    const exit = await create({ payload: { document } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      setCreated(exit.value.name)
      host.toast({
        tone: "success",
        title: ScheduleMessages.text("proposal.createdToast", { label: document.label }),
      })
      return
    }
    const refusal = refusalOf(exit.cause)
    setFailure(
      refusal !== null
        ? refusal.message
        : isConnectionLost(Cause.squash(exit.cause))
          ? ScheduleMessages.text("form.notCreated")
          : failureTextOf(exit),
    )
  }

  const onLaunch = () => {
    if (!canLaunch || once === null || subject === null) return
    launch({
      targets: [],
      subject,
      prefill: {
        inputs: proposal.inputs,
        workspace: workspace?.id ?? null,
        start: { _tag: "NotBefore", at: once.at },
      },
    })
  }

  return (
    <article
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-raised p-4"
      data-testid="schedule-proposal"
    >
      <header className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-tint-violet text-tint-violet-fg">
          <CalendarClock aria-hidden className="size-4" />
        </span>
        <h3 className="min-w-0 text-body font-semibold text-primary">
          {t("proposal.title", { label: label === "" ? input.label : label })}
        </h3>
      </header>
      <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-small">
        <dt className="text-secondary">{t("proposal.when")}</dt>
        <dd className="min-w-0 text-primary">{whenWords}</dd>
        <dt className="text-secondary">{t("proposal.runs")}</dt>
        <dd className="min-w-0 text-primary">{actionWords}</dd>
        <dt className="text-secondary">{t("proposal.in")}</dt>
        <dd className="min-w-0 text-primary">
          {workspace !== null
            ? workspace.name
            : t(placed ? "pane.anywhere" : "sentence.noWorkspace")}
        </dd>
        {next.length === 0 ? null : (
          <>
            <dt className="text-secondary">{t("proposal.next")}</dt>
            <dd className="min-w-0 text-primary">
              {next.map((at) => `${f.date(at)}, ${f.time(at)}`).join(" · ")}
            </dd>
          </>
        )}
      </dl>
      {when === null || once !== null ? null : (
        <p className="text-small text-secondary">
          {say(volumeOf([], when, world.zone).often)}.{" "}
          {late.run === "skip"
            ? t("sentence.lateSkip")
            : late.within === null
              ? t("sentence.lateAny")
              : t("sentence.late", { minutes: late.within })}
        </p>
      )}
      {when === null || once !== null ? null : (
        <>
          <MissedLine when={when} late={late} now={world.now} zone={world.zone} />
          <LastWeek when={when} late={late} now={world.now} zone={world.zone} />
        </>
      )}
      {when === null ? null : (
        <p className={`text-small ${start.blocks ? "text-warning" : "text-secondary"}`}>
          <TextView text={start.text} />
        </p>
      )}
      {problems.length === 0 ? null : (
        <Banner tone="waiting">{problems.map((one) => say(one)).join(" ")}</Banner>
      )}
      {failure === null ? null : (
        <Banner tone="danger" onDismiss={() => setFailure(null)}>
          <TextView text={failure} />
        </Banner>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {savedName !== null ? (
          <>
            <StatusBadge tone="success" icon={Check} label={t("proposal.created")} />
            <Button
              variant="secondary"
              size="sm"
              icon={SquarePen}
              href={hrefOf(scheduleRoute(savedName))}
              aria-label={`${t("proposal.openSaved")} · ${label}`}
            >
              {t("proposal.openSaved")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" size="sm" icon={SquarePen} onClick={open}>
              {t("proposal.open")}
            </Button>
            {once !== null ? (
              <Button variant="primary" size="sm" disabled={!canLaunch} onClick={onLaunch}>
                {t("sentence.launchAt", { time: `${f.date(once.at)}, ${f.time(once.at)}` })}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                pending={pending}
                disabled={!canCreate}
                onClick={() => void onCreate()}
              >
                {t("sentence.create")}
              </Button>
            )}
          </>
        )}
      </div>
    </article>
  )
}
