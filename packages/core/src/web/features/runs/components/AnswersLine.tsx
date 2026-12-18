import { type PermissionMode, type Run, ruleKeyOf } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Disclosure } from "@daive/sdk/ui"
import { hrefOf, runAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Cause, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  CornerDownRight,
  type LucideIcon,
  Plug,
  ShieldAlert,
  Sparkles,
  User,
  Zap,
} from "lucide-react"
import { automationsAtom } from "../../automations/index.ts"
import { MODES, SessionsWebMessages, sessionsAtom } from "../../sessions/index.ts"
import { RunsWebMessages } from "../messages.ts"
import {
  type AnswersIcon,
  type AnswersRef,
  answersHrefOf,
  answersOf,
  answersParamOf,
  boundsOf,
  cutAround,
  type RefState,
  refShownOf,
} from "../model/answers.ts"
import { isUnknownRun } from "../model/runsModel.ts"

const ICONS: Readonly<Record<AnswersIcon, LucideIcon>> = {
  me: User,
  rule: Zap,
  plugin: Plug,
  step: CornerDownRight,
  claude: Sparkles,
  unreadable: ShieldAlert,
}

/** Where a name stands in a sentence while it is drawn: a mark no message holds. */
const MARK = "\u2063\u2063"

/** The mode of a session in the words of the sessions ("Ask me", "Auto"). */
const modeWord = (mode: PermissionMode) =>
  SessionsWebMessages.text(MODES.find((one) => one.value === mode)?.label ?? "modeDefault")

/** Whether the rule `key` (`<owner>/<id>`) is still kept: read from every rule, live. */
const useRuleState = (key: string | null): RefState => {
  const automations = useAtomValue(automationsAtom)
  if (key === null || AsyncResult.isInitial(automations)) return { _tag: "Reading" }
  if (AsyncResult.isFailure(automations)) return { _tag: "Failed" }
  return automations.value.rules.some((rule) => ruleKeyOf(rule) === key)
    ? { _tag: "Found", name: key }
    : { _tag: "Gone" }
}

/** The run `id` is a step of: read, then named by its label. */
const useParentState = (id: string): RefState => {
  const show = useText()
  const result = useAtomValue(runAtom(id))
  if (AsyncResult.isSuccess(result)) return { _tag: "Found", name: show(result.value.label) }
  if (AsyncResult.isInitial(result)) return { _tag: "Reading" }
  const error = Option.getOrUndefined(Cause.findErrorOption(result.cause))
  return isUnknownRun(error) ? { _tag: "Gone" } : { _tag: "Failed" }
}

/** The session it was launched from: named by its title while Daive holds it. */
const useSessionState = (id: string | null): RefState => {
  const sessions = useAtomValue(sessionsAtom)
  if (id === null || AsyncResult.isInitial(sessions)) return { _tag: "Reading" }
  if (AsyncResult.isFailure(sessions)) return { _tag: "Failed" }
  const found = sessions.value.find((one) => one.id === id)
  return found === undefined ? { _tag: "Gone" } : { _tag: "Found", name: found.title }
}

/** What the sentence names: a link to it, or its name alone when it is gone or a plugin. */
const RefView = ({
  answers,
  state,
}: {
  readonly answers: AnswersRef
  readonly state: RefState
}) => {
  const shown = refShownOf(answers, state)
  const href = answersHrefOf(answers)
  return shown.link && href !== null ? (
    <a href={hrefOf(href)} className="text-link hover:underline">
      <TextView text={shown.text} />
    </a>
  ) : (
    <TextView text={shown.text} />
  )
}

const ParentRef = ({ answers }: { readonly answers: Extract<AnswersRef, { _tag: "Run" }> }) => (
  <RefView answers={answers} state={useParentState(answers.run)} />
)

const OtherRef = ({ answers }: { readonly answers: Exclude<AnswersRef, { _tag: "Run" }> }) => {
  const rule = useRuleState(answers._tag === "Rule" ? answers.rule : null)
  const session = useSessionState(answers._tag === "Session" ? answers.session : null)
  // A plugin is named by its id, and never read.
  const state: RefState =
    answers._tag === "Rule" ? rule : answers._tag === "Session" ? session : { _tag: "Reading" }
  return <RefView answers={answers} state={state} />
}

/**
 * The line under a run's facts: who answers for it, in one sentence (a rule, a parent or a session
 * named by a link), its icon saying the same as its first words, and, folded under it, what it may
 * do.
 */
export const AnswersLine = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const show = useText()
  const answers = answersOf(run)
  const Icon = ICONS[answers.icon]
  const param = answersParamOf(answers.key)
  const key = `answers.${answers.key}` as const
  const sentence = show(
    RunsWebMessages.text(
      key as "answers.me",
      ...((param === null ? [] : [{ [param]: MARK }]) as []),
    ),
  )
  const cut = answers.ref === null ? null : cutAround(sentence, MARK)
  const ref = answers.ref
  return (
    <div
      className="flex min-w-0 items-start gap-2 text-body text-secondary"
      data-testid="run-answers"
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-tertiary" />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="min-w-0">
          {cut === null || ref === null ? (
            sentence
          ) : (
            <>
              {cut[0]}
              {ref._tag === "Run" ? <ParentRef answers={ref} /> : <OtherRef answers={ref} />}
              {cut[1]}
            </>
          )}
        </p>
        <Disclosure title={t("bounds.title")}>
          <ul className="flex flex-col gap-1 text-small text-secondary">
            {boundsOf(run.grant, modeWord).map((line) => (
              <li key={show(line)}>
                <TextView text={line} />
              </li>
            ))}
          </ul>
        </Disclosure>
      </div>
    </div>
  )
}
