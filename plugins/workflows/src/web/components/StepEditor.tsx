import {
  asGroup,
  type CatalogSnapshot,
  completeFilter,
  EMPTY_FILTER,
  type FilterGrammar,
  type FilterGroup,
  type FilterSubject,
  filterMatches,
  type InputSpec,
  type Issue,
  issueText,
  type Launchable,
  parseFilter,
  printFilter,
  subjectKey,
  type TrustedValue,
  textOf,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  Checkbox,
  Field,
  FormSection,
  IconButton,
  Input,
  IssueList,
  type LucideIcon,
  SegmentedControl,
  Select,
} from "@daive/sdk/ui"
import { ConditionsField, type FilterWords, SpecsEditor, StillRead } from "@daive/sdk/web"
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  LifeBuoy,
  ListChecks,
  Plus,
  TextCursorInput,
  Trash2,
} from "lucide-react"
import { type ReactNode, useMemo, useRef, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { ActionStep, Step, WorkflowDocument } from "../../shared/document.ts"
import { inputSpecsOf } from "../../shared/keep.ts"
import {
  conditionSubject,
  grammarOf,
  type Known,
  knownAt,
  knownInside,
  type Ref,
  refText,
  sessionsBefore,
  type Trusted,
  targetKindOf,
  waitGrammarOf,
} from "../../shared/refs.ts"
import { addChoice, updateStep } from "../model/edit.ts"
import { answerReaders, labelAnswer } from "../model/fields.ts"
import { targetGivenOf } from "../model/given.ts"
import { titleOf } from "../model/graph.ts"
import { CodeInputs, CodeOf } from "./CodeStep.tsx"
import { useCardLook } from "./canvasNodes.ts"
import { type Change, FieldsEditor, fieldsPlace, useStillRead } from "./FieldsEditor.tsx"
import { GivenField, TextWithValues } from "./GivenField.tsx"

/** A condition's text as a tree for the editor; an empty tree for a text it cannot read. */
const treeOf = (grammar: FilterGrammar, text: string): FilterGroup => {
  if (text.trim() === "") return EMPTY_FILTER
  const parsed = parseFilter(grammar, text)
  return parsed._tag === "Error" ? EMPTY_FILTER : asGroup(parsed.filter)
}

/** What a condition's field is called: its reference, as the workflow writes it. */
const WORDS: FilterWords = { field: (field) => field }

/**
 * A condition (`If`, `Repeat until`, `Wait until`), with the conditions editor of the filters,
 * and what it is worth now: on the values of the last try, `true now`, `false now`.
 */
const ConditionField = ({
  label,
  value,
  onChange,
  grammar,
  now,
}: {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly grammar: FilterGrammar
  /** The values of its fields as the last try left them; `null` before a try. */
  readonly now: FilterSubject | null
}) => {
  const t = useT(WorkflowsMessages)
  const [held, setHeld] = useState(() => ({ text: value, tree: treeOf(grammar, value) }))
  // Changed from elsewhere (undone, applied from the JSON, written by Claude): read again.
  if (held.text !== value) setHeld({ text: value, tree: treeOf(grammar, value) })
  const parsed = value.trim() === "" ? null : parseFilter(grammar, value)
  const first = grammar.fields[0]?.name ?? ""
  const worth =
    now === null || parsed === null || parsed._tag === "Error"
      ? null
      : filterMatches(grammar, parsed.filter, now, null)
  return (
    <Field
      label={label}
      error={parsed?._tag === "Error" ? <TextView text={parsed.error.message} /> : undefined}
      help={
        worth === null
          ? undefined
          : t(worth ? "bench.trueNow" : "bench.falseNow", { condition: value })
      }
    >
      {() => (
        <>
          {first === "" ? (
            <Input value={value} onChange={(event) => onChange(event.target.value)} />
          ) : (
            <ConditionsField
              grammar={grammar}
              words={WORDS}
              value={held.tree}
              firstField={first}
              empty={t("bench.noCondition")}
              onChange={(next) => {
                const text = printFilter(grammar, completeFilter(grammar, next))
                setHeld({ text, tree: next })
                onChange(text)
              }}
            />
          )}
        </>
      )}
    </Field>
  )
}

export interface StepEditorProps {
  readonly document: WorkflowDocument
  readonly step: Step
  readonly catalog: CatalogSnapshot
  readonly onChange: (step: Step) => void
  /** A change that reaches beyond the step: what reads a field or an answer renamed here. */
  readonly onEdit: Change
  /** What each of its inputs was on the last try; `null` before one. */
  readonly last: Readonly<Record<string, TrustedValue>> | null
  /** What a reference read on the last try, for what a condition is worth now. */
  readonly read: (ref: Ref) => Trusted | null
  /** The issues of the step, each at its place in the document. */
  readonly issues: ReadonlyArray<Issue>
  /** Where the step is in the document (`steps.1.steps.0`). */
  readonly at: string
  /** The draft it is in. */
  readonly bench: string
  /** The steps of its list, itself included: what a wait's `fresh` may name. */
  readonly siblings: ReadonlyArray<Step>
}

const knownBefore = (document: WorkflowDocument, step: Step, catalog: CatalogSnapshot) =>
  knownAt(document, step.id, catalog)

/** The actions a step may call: the listed ones (a draft never calls a draft). */
const actionsOf = (catalog: CatalogSnapshot): ReadonlyArray<Launchable> => catalog.launchables

/** One numbered card of the panel. */
const Part = ({
  id,
  icon,
  step,
  title,
  description,
  issues = 0,
  children,
}: {
  readonly id: string
  readonly icon: LucideIcon
  readonly step: number
  readonly title: ReactNode
  readonly description?: ReactNode
  readonly issues?: number
  readonly children: ReactNode
}) => (
  <FormSection
    id={id}
    variant="step"
    icon={icon}
    step={step}
    title={title}
    description={description}
    status={issues > 0 ? { issues } : undefined}
  >
    <div className="flex flex-col gap-4">{children}</div>
  </FormSection>
)

/** The choice that opens a session of its own: no step has this id. */
const NEW_SESSION = "$new"

/**
 * Whether an action opens a session of its own or goes on in the one of an agent before it, which
 * gives it its action, its target and its inputs. Nothing to choose before any agent.
 */
const SessionField = ({
  document,
  step,
  catalog,
  onChange,
}: {
  readonly document: WorkflowDocument
  readonly step: ActionStep
  readonly catalog: CatalogSnapshot
  readonly onChange: (step: Step) => void
}) => {
  const t = useT(WorkflowsMessages)
  const openers = sessionsBefore(document, step.id, catalog)
  if (openers.length === 0 && step.session === undefined) return null
  const session = step.session
  const known = openers.some((one) => one.id === session)
  const labelled = openers.map((one) => ({ value: one.id, label: one.label ?? one.id }))
  // One that is gone or cannot be taken stays shown: its problem says why.
  const all =
    session === undefined || known ? labelled : [...labelled, { value: session, label: session }]
  const shown = all.find((one) => one.value === session)
  return (
    <Field
      label={t("bench.session")}
      help={shown === undefined ? undefined : t("bench.sessionHelp", { step: shown.label })}
    >
      {(ids) => (
        <Select
          id={ids.id}
          aria-describedby={ids.describedBy}
          value={session ?? NEW_SESSION}
          options={[
            { value: NEW_SESSION, label: t("bench.sessionNew") },
            ...all.map((one) => ({
              value: one.value,
              label: t("bench.sessionOf", { step: one.label }),
            })),
          ]}
          onChange={(value: string) => {
            const { session: _session, message = "", ...own } = step
            if (value === NEW_SESSION) return onChange(own)
            const opener = openers.find((one) => one.id === value)
            if (opener === undefined) return
            const { target: _target, inputs: _inputs, ...rest } = own
            onChange({ ...rest, action: opener.action, session: value, message })
          }}
        />
      )}
    </Field>
  )
}

/**
 * The settings of a step, in the editor's panel: what it is and does, what it gets (each input, a
 * reference or a value, the last try's value underneath), and what the workflow does if it fails.
 */
export const StepEditor = ({
  document,
  step,
  catalog,
  onChange,
  onEdit,
  last,
  read,
  issues,
  at,
  bench,
  siblings,
}: StepEditorProps) => {
  // A field of a question, an output of a code, tells its own, on its row.
  const own = issues.filter(
    (issue) =>
      issue.at?.startsWith(`${at}.fields.`) !== true &&
      issue.at?.startsWith(`${at}.outputs.`) !== true,
  )
  const t = useT(WorkflowsMessages)
  const text = useText()
  // A repeat's condition is read after each turn: what its steps gave is known too.
  const known = useMemo(
    () => (step.kind === "repeat" ? knownInside : knownBefore)(document, step, catalog),
    [document, step, catalog],
  )
  const grammar = useMemo(() => grammarOf(known), [known])
  const now = useMemo(
    () => (last === null ? null : conditionSubject(known, read)),
    [last, known, read],
  )
  const lookOf = useCardLook()
  const set = (change: Partial<Step>) => onChange({ ...step, ...change } as Step)

  const goesOn = step.kind === "action" && step.session !== undefined
  const specs = goesOn ? [] : (inputSpecsOf(step, catalog) ?? [])
  const takes = useMemo(
    () => targetGivenOf(document, step, known, catalog),
    [document, step, known, catalog],
  )
  const workflowKind = targetKindOf(document)
  // The target itself is told once, by what the step works on.
  const told = (spec: InputSpec) =>
    typeof spec.type === "object" &&
    "target" in spec.type &&
    takes.kind === spec.type.target &&
    inputs[spec.name] === undefined
  const inputs =
    step.kind === "action" || step.kind === "function" || step.kind === "event"
      ? (step.inputs ?? {})
      : {}

  const body = (() => {
    switch (step.kind) {
      case "action": {
        const all = actionsOf(catalog)
        return (
          <>
            {step.session !== undefined ? null : (
              <Field label={t("bench.action")}>
                {(ids) => (
                  <Select
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    value={step.action}
                    placeholder={t("bench.pickAction")}
                    options={all.map((one) => ({
                      value: subjectKey(one.subject),
                      label: text(one.label),
                    }))}
                    onChange={(value: string) => set({ action: value })}
                  />
                )}
              </Field>
            )}
            <SessionField document={document} step={step} catalog={catalog} onChange={onChange} />
          </>
        )
      }
      case "function": {
        return (
          <Field label={t("bench.function")}>
            {(ids) => (
              <Select
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={step.function}
                placeholder={t("bench.pickFunction")}
                options={catalog.functions.map((one) => ({ value: one.id, label: one.id }))}
                onChange={(value: string) => set({ function: value })}
              />
            )}
          </Field>
        )
      }
      case "event": {
        const events = catalog.events ?? []
        return events.length === 0 ? (
          <p className="text-small text-secondary">
            {t("bench.noEvents")}{" "}
            <a className="text-accent underline" href="/events" data-leaves>
              {t("bench.openEvents")}
            </a>
          </p>
        ) : (
          <Field label={t("bench.event")} help={t("bench.eventForReal")}>
            {(ids) => (
              <Select
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={step.event}
                placeholder={t("bench.pickEvent")}
                options={events.map((one) => ({ value: one.name, label: text(one.label) }))}
                onChange={(value: string) => set({ event: value })}
              />
            )}
          </Field>
        )
      }
      case "code":
        return <CodeOf step={step} onChange={onChange} />
      case "ask":
        return (
          <>
            <TextWithValues
              label={t("bench.question")}
              value={step.question}
              known={known}
              onChange={(question) => set({ question })}
            />
            <TextWithValues
              label={t("bench.show")}
              value={step.show ?? ""}
              multiline
              known={known}
              onChange={(value) => {
                const { show: _show, ...rest } = step
                onChange(value === "" ? rest : { ...rest, show: value })
              }}
            />
          </>
        )
      case "wait": {
        const waitGrammar = waitGrammarOf(known)
        return (
          <>
            <Field label={t("bench.waitFor")} help="10 minutes, 2 hours, 1 day">
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={step.for ?? ""}
                  onChange={(event) => {
                    const { for: _for, ...rest } = step
                    onChange(
                      event.target.value === "" ? rest : { ...rest, for: event.target.value },
                    )
                  }}
                />
              )}
            </Field>
            <ConditionField
              label={t("bench.waitUntil")}
              value={step.until ?? ""}
              grammar={waitGrammar}
              now={now}
              onChange={(value) => {
                const { until: _until, ...rest } = step
                onChange(value === "" ? rest : { ...rest, until: value })
              }}
            />
            <Field label={t("bench.upTo")}>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={step.upTo ?? ""}
                  onChange={(event) => {
                    const { upTo: _upTo, ...rest } = step
                    onChange(
                      event.target.value === "" ? rest : { ...rest, upTo: event.target.value },
                    )
                  }}
                />
              )}
            </Field>
            {step.until === undefined ? null : (
              <FreshField step={step} before={siblings} known={known} onChange={onChange} />
            )}
          </>
        )
      }
      case "if":
        return (
          <>
            {step.cases.map((one, index) => (
              <Removable
                key={index}
                label={t("editor.removeCase")}
                onRemove={
                  step.cases.length < 2
                    ? null
                    : () => set({ cases: step.cases.filter((_, at) => at !== index) })
                }
              >
                <ConditionField
                  label={t("bench.case", { index: index + 1 })}
                  value={one.when}
                  grammar={grammar}
                  now={now}
                  onChange={(when) =>
                    set({
                      cases: step.cases.map((it, at) => (at === index ? { ...it, when } : it)),
                    })
                  }
                />
              </Removable>
            ))}
            <span>
              <Button
                variant="ghost"
                size="sm"
                icon={Plus}
                onClick={() => set({ cases: [...step.cases, { when: "", steps: [] }] })}
              >
                {t("bench.addCase")}
              </Button>
            </span>
          </>
        )
      case "parallel":
        return (
          <>
            {step.branches.map((one, index) => (
              <Removable
                key={index}
                label={t("editor.removeBranch")}
                onRemove={
                  step.branches.length < 2
                    ? null
                    : () => set({ branches: step.branches.filter((_, at) => at !== index) })
                }
              >
                <Field label={t("bench.branch", { index: index + 1 })}>
                  {(ids) => (
                    <Input
                      id={ids.id}
                      aria-describedby={ids.describedBy}
                      value={one.label}
                      onChange={(event) =>
                        set({
                          branches: step.branches.map((it, at) =>
                            at === index ? { ...it, label: event.target.value } : it,
                          ),
                        })
                      }
                    />
                  )}
                </Field>
              </Removable>
            ))}
            <span>
              <Button
                variant="ghost"
                size="sm"
                icon={Plus}
                onClick={() =>
                  set({
                    branches: [
                      ...step.branches,
                      { label: String(step.branches.length + 1), steps: [] },
                    ],
                  })
                }
              >
                {t("bench.addBranch")}
              </Button>
            </span>
          </>
        )
      case "each":
        return (
          <>
            <TextWithValues
              label={t("bench.of")}
              value={step.of}
              known={known}
              offered={known.filter((one) => typeof one.type === "object" && "list" in one.type)}
              onChange={(value) => set({ of: value })}
            />
            <Field label={t("bench.atOnce")}>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  type="number"
                  min={1}
                  max={10}
                  value={step.atOnce ?? 3}
                  onChange={(event) => {
                    const value = Math.min(
                      10,
                      Math.max(1, Math.round(Number(event.target.value) || 3)),
                    )
                    set({ atOnce: value })
                  }}
                />
              )}
            </Field>
          </>
        )
      case "repeat":
        return (
          <>
            <ConditionField
              label={t("bench.waitUntil")}
              value={step.until}
              grammar={grammar}
              now={now}
              onChange={(until) => set({ until })}
            />
            <Field label={t("bench.turnsUpTo")}>
              {() => (
                <SegmentedControl
                  aria-label={t("bench.turnsUpTo")}
                  value={String(step.upTo)}
                  options={["1", "2", "3", "4", "5"].map((one) => ({ value: one, label: one }))}
                  onChange={(value) => set({ upTo: Number(value) })}
                />
              )}
            </Field>
          </>
        )
    }
  })()

  const code = step.kind === "code"
  const calls = step.kind === "action" || step.kind === "function" || step.kind === "event"
  const fn =
    step.kind === "function" ? catalog.functions.find((one) => one.id === step.function) : undefined
  return (
    <div className="flex flex-col gap-3" data-step={step.id}>
      <Part
        id="step-what"
        icon={lookOf(step.kind, step).icon}
        step={1}
        title={t("editor.what")}
        issues={own.length}
      >
        <Field label={t("bench.stepLabel")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={step.label ?? ""}
              placeholder={text(titleOf({ ...step, label: "" }, catalog))}
              onChange={(event) => {
                const { label: _label, ...rest } = step
                onChange(
                  event.target.value === ""
                    ? (rest as Step)
                    : ({ ...rest, label: event.target.value } as Step),
                )
              }}
            />
          )}
        </Field>
        {body}
        <IssueList
          issues={own.map((issue, index) => <TextView key={index} text={issueText(issue)} />)}
        />
      </Part>
      {step.kind === "ask" ? (
        <>
          <Part
            id="step-form"
            icon={TextCursorInput}
            step={2}
            title={t("editor.form")}
            description={t("editor.formHelp")}
          >
            <FieldsEditor
              bench={bench}
              document={document}
              form={step.id}
              issues={issues}
              at={`${at}.fields`}
              onChange={onEdit}
            />
          </Part>
          <Part
            id="step-answers"
            icon={ListChecks}
            step={3}
            title={t("editor.answers")}
            description={t("editor.answersHelp")}
          >
            <Answers document={document} step={step} onEdit={onEdit} />
          </Part>
        </>
      ) : null}
      {calls ? (
        <Part id="step-gets" icon={ArrowDownToLine} step={2} title={t("editor.gets")}>
          {step.kind === "action" && step.session !== undefined ? (
            <TextWithValues
              label={t("bench.message")}
              value={step.message ?? ""}
              multiline
              known={known}
              onChange={(message) => set({ message })}
            />
          ) : null}
          {goesOn && last?.message !== undefined ? (
            <p className="whitespace-pre-wrap text-small text-secondary">
              {t("bench.messageLast", { message: textOf(last.message.value) })}
            </p>
          ) : null}
          {takes.kind === null ? null : (
            <GivenField
              spec={{
                name: "target",
                label: WorkflowsMessages.text("given.target"),
                type: { target: takes.kind },
              }}
              value={calls && step.kind !== "event" ? step.target : undefined}
              known={known}
              last={undefined}
              fromTarget={workflowKind === null ? null : t("given.workflowTarget")}
              onChange={(value) => {
                const { target: _target, ...rest } = step as Extract<Step, { kind: "action" }>
                onChange(typeof value === "string" ? { ...rest, target: value } : rest)
              }}
            />
          )}
          {goesOn ? null : specs.length === 0 && takes.kind === null ? (
            <p className="text-small text-secondary">{t("editor.getsNothing")}</p>
          ) : (
            specs
              .filter((spec) => !told(spec))
              .map((spec) => (
                <GivenField
                  key={spec.name}
                  spec={spec}
                  value={inputs[spec.name]}
                  known={known}
                  last={last?.[spec.name]}
                  fromTarget={
                    inputs[spec.name] === undefined && takes.filled.has(spec.name)
                      ? t("given.fromTarget")
                      : null
                  }
                  onChange={(value) => {
                    const next = { ...inputs }
                    if (value === undefined) delete next[spec.name]
                    else next[spec.name] = value
                    set({ inputs: next } as Partial<Step>)
                  }}
                />
              ))
          )}
        </Part>
      ) : null}
      {step.kind === "code" ? (
        <>
          <Part
            id="step-gets"
            icon={ArrowDownToLine}
            step={2}
            title={t("editor.gets")}
            description={t("bench.codeGets")}
          >
            <CodeInputs step={step} known={known} onChange={onChange} />
          </Part>
          <Part
            id="step-gives"
            icon={ArrowUpFromLine}
            step={3}
            title={t("bench.codeGives")}
            description={t("bench.codeGivesHelp")}
          >
            <SpecsEditor
              kind="outputs"
              place={fieldsPlace(bench, step.id)}
              specs={step.outputs ?? []}
              issues={issues}
              at={`${at}.outputs`}
              reserved={["ok", "error"]}
              refOf={(path) => refText(`${step.id}.${path.join(".")}`)}
              onChange={(next, typing) =>
                onEdit(
                  (now) =>
                    updateStep(now, step.id, (one) => {
                      if (one.kind !== "code") return one
                      const { outputs: _outputs, ...rest } = one
                      return next.length === 0 ? rest : { ...rest, outputs: next }
                    }),
                  typing === null ? null : `output:${step.id}:${typing}`,
                )
              }
            />
          </Part>
        </>
      ) : null}
      {calls || code ? (
        <Part
          id="step-fails"
          icon={LifeBuoy}
          step={code ? 4 : 3}
          title={t("bench.ifFails")}
          description={t("editor.failsHelp")}
        >
          <SegmentedControl
            aria-label={t("bench.ifFails")}
            value={step.ifFails ?? "stop"}
            options={[
              { value: "stop", label: t("bench.ifFailsStop") },
              { value: "continue", label: t("bench.ifFailsContinue") },
            ]}
            onChange={(value) => {
              const { ifFails: _ifFails, ...rest } = step
              onChange(
                value === "stop" ? (rest as Step) : ({ ...rest, ifFails: "continue" } as Step),
              )
            }}
          />
          {step.kind !== "function" || fn?.effect === "write" ? null : (
            <Field label={t("bench.retries")}>
              {() => (
                <SegmentedControl
                  aria-label={t("bench.retries")}
                  value={String(step.retries ?? 0)}
                  options={["0", "1", "2", "3"].map((one) => ({
                    value: one,
                    label: one === "0" ? t("bench.retriesNone") : one,
                  }))}
                  onChange={(value) => {
                    const { retries: _retries, ...rest } = step
                    onChange(
                      value === "0" ? rest : { ...rest, retries: Number(value) as 1 | 2 | 3 },
                    )
                  }}
                />
              )}
            </Field>
          )}
        </Part>
      ) : null}
    </div>
  )
}

/** The answers of a question, each a button of its card; none: « Go on » alone. */
const Answers = ({
  document,
  step,
  onEdit,
}: {
  readonly document: WorkflowDocument
  readonly step: Extract<Step, { kind: "ask" }>
  readonly onEdit: Change
}) => {
  const t = useT(WorkflowsMessages)
  const stillRead = useStillRead()
  const [removing, setRemoving] = useState<number | null>(null)
  const add = useRef<HTMLSpanElement | null>(null)
  const choices = step.choices ?? []
  const next =
    choices.length === 0
      ? t("editor.answerYes")
      : choices.length === 1
        ? t("editor.answerNo")
        : t("editor.answer", { index: choices.length + 1 })
  const set = (change: (now: typeof choices) => typeof choices) =>
    onEdit((now) =>
      updateStep(now, step.id, (one) => {
        if (one.kind !== "ask") return one
        const { choices: before = [], ...rest } = one
        const after = change(before)
        return after.length === 0 ? rest : { ...rest, choices: after }
      }),
    )
  const remove = (index: number) => {
    setRemoving(null)
    set((now) => now.filter((_, at) => at !== index))
    add.current?.querySelector("button")?.focus()
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {choices.length === 0 ? (
        <p className="text-small text-secondary">{t("editor.noAnswers")}</p>
      ) : (
        choices.map((one, index) => {
          const readers = answerReaders(document, step.id, one.name)
          return (
            <div key={index} className="flex flex-col gap-2">
              <div className="flex items-center gap-1">
                <Input
                  className="min-w-0 flex-1"
                  aria-label={t("editor.answer", { index: index + 1 })}
                  value={one.label}
                  onChange={(event) => {
                    const label = event.target.value
                    onEdit(
                      (now) => labelAnswer(now, step.id, index, label),
                      `answer:${step.id}:${index}`,
                    )
                  }}
                />
                <IconButton
                  icon={Trash2}
                  size="sm"
                  label={t("editor.removeAnswer")}
                  onClick={() => (readers.steps.length > 0 ? setRemoving(index) : remove(index))}
                />
              </div>
              {removing === index && readers.steps.length > 0 ? (
                <StillRead onKeep={() => setRemoving(null)} onRemove={() => remove(index)}>
                  {stillRead(readers)}
                </StillRead>
              ) : null}
            </div>
          )
        })
      )}
      <span ref={add}>
        <Button
          variant="ghost"
          size="sm"
          icon={Plus}
          onClick={() => set((now) => addChoice(now, next))}
        >
          {t("editor.addAnswer")}
        </Button>
      </span>
    </div>
  )
}

/** A case or a branch, with its button to remove it, and what it holds with it. */
const Removable = ({
  label,
  onRemove,
  children,
}: {
  readonly label: string
  /** `null` for the last one: a block keeps one. */
  readonly onRemove: (() => void) | null
  readonly children: ReactNode
}) => (
  <div className="relative">
    {children}
    {onRemove === null ? null : (
      <IconButton
        icon={Trash2}
        size="sm"
        label={label}
        className="absolute -top-1 right-0"
        onClick={onRemove}
      />
    )}
  </div>
)

/**
 * `Ignore what was already there when “Fix” began`: the field of the target compared, read as the
 * step `since` began; a wait passes only once it changed.
 */
const FreshField = ({
  step,
  before,
  known,
  onChange,
}: {
  readonly step: Extract<Step, { kind: "wait" }>
  readonly before: ReadonlyArray<Step>
  readonly known: ReadonlyArray<Known>
  readonly onChange: (step: Step) => void
}) => {
  const t = useT(WorkflowsMessages)
  const index = before.findIndex((one) => one.id === step.id)
  const candidates = (index < 0 ? [] : before.slice(0, index)).filter(
    (one) => one.kind === "action" || one.kind === "function",
  )
  const fields = known.filter((one) => one.ref.startsWith("target.")).map((one) => one.ref.slice(7))
  const since = step.fresh?.since ?? candidates.at(-1)?.id
  if (since === undefined) return null
  const sinceStep = candidates.find((one) => one.id === since)
  const field = step.fresh?.field ?? (fields.includes("pipeline_sha") ? "pipeline_sha" : fields[0])
  return (
    <div className="flex flex-col gap-2">
      <Checkbox
        checked={step.fresh !== undefined}
        label={t("bench.ignoreOld", { step: sinceStep?.label ?? since })}
        onChange={(checked) => {
          const { fresh: _fresh, ...rest } = step
          onChange(checked && field !== undefined ? { ...rest, fresh: { field, since } } : rest)
        }}
      />
      {step.fresh === undefined ? null : (
        <Field label={t("bench.fieldCompared")}>
          {(ids) => (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={step.fresh?.field ?? ""}
              options={fields.map((one) => ({ value: one, label: one }))}
              onChange={(value: string) =>
                onChange({ ...step, fresh: { field: value, since: step.fresh?.since ?? since } })
              }
            />
          )}
        </Field>
      )}
    </div>
  )
}
