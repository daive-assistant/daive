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
  type Launchable,
  parseFilter,
  printFilter,
  type RunStepHead,
  subjectKey,
  type Text,
  type TrustedValue,
  textOf,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Badge,
  Button,
  Checkbox,
  Field,
  Input,
  ReferenceField,
  SegmentedControl,
  Select,
} from "@daive/sdk/ui"
import { ConditionsField, type FilterWords } from "@daive/sdk/web"
import { CornerDownRight, Plus, TriangleAlert } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { Given, Step, WorkflowDocument } from "../../shared/document.ts"
import { inputSpecsOf } from "../../shared/keep.ts"
import {
  conditionSubject,
  grammarOf,
  type Known,
  knownAt,
  type Ref,
  type Trusted,
  waitGrammarOf,
} from "../../shared/refs.ts"
import { GivenField, referenceGroupsOf } from "./GivenField.tsx"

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
  const [tree, setTree] = useState<FilterGroup>(() => treeOf(grammar, value))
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
              value={tree}
              firstField={first}
              empty={t("bench.noCondition")}
              onChange={(next) => {
                setTree(next)
                onChange(printFilter(grammar, completeFilter(grammar, next)))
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
  /** What the step was given and gave on the last try; `null` before one. */
  readonly last: {
    readonly head: RunStepHead | null
    readonly inputs: Readonly<Record<string, TrustedValue>>
    readonly outputs: Readonly<Record<string, TrustedValue>>
  } | null
  /** What a reference read on the last try, for what a condition is worth now. */
  readonly read: (ref: Ref) => Trusted | null
  /** The issues of the step, in words. */
  readonly issues: ReadonlyArray<Text>
  /** Blocks around it, outermost first: each opens its own panel. */
  readonly within: ReadonlyArray<Step>
  /** The steps of its list, itself included: what a wait's `fresh` may name. */
  readonly siblings: ReadonlyArray<Step>
  readonly onOpen: (id: string) => void
  /** Adds a step first in the part `part` of this block. */
  readonly onAddInside: (part: number) => void
  /** The step's own buttons: Run to here, Run the other items. */
  readonly actions: ReactNode
  /** A line the bench says of it: never run, not in this project, not followed. */
  readonly notes: ReactNode
}

/** The actions a step may call: the listed ones (a draft never calls a draft). */
const actionsOf = (catalog: CatalogSnapshot): ReadonlyArray<Launchable> => catalog.launchables

/**
 * The panel of a step on the bench: what it is, what it gets (each input, a reference or a value,
 * the last try's value underneath), what it gave, and what it does if it fails.
 */
export const StepEditor = ({
  document,
  step,
  catalog,
  onChange,
  last,
  read,
  issues,
  within,
  siblings,
  onOpen,
  onAddInside,
  actions,
  notes,
}: StepEditorProps) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const known = useMemo(() => knownAt(document, step.id, catalog), [document, step.id, catalog])
  const grammar = useMemo(() => grammarOf(known), [known])
  const now = useMemo(
    () => (last === null ? null : conditionSubject(known, read)),
    [last, known, read],
  )
  const set = (change: Partial<Step>) => onChange({ ...step, ...change } as Step)

  const inputsOf = (specs: ReadonlyArray<InputSpec>, given: Readonly<Record<string, Given>>) => (
    <section className="flex flex-col gap-3" aria-label={t("bench.gets")}>
      <h4 className="text-caption font-medium text-tertiary uppercase">{t("bench.gets")}</h4>
      {specs.map((spec) => (
        <GivenField
          key={spec.name}
          spec={spec}
          value={given[spec.name]}
          known={known}
          last={last?.inputs[spec.name]}
          onChange={(value) => {
            const next = { ...given }
            if (value === undefined) delete next[spec.name]
            else next[spec.name] = value
            set({ inputs: next } as Partial<Step>)
          }}
        />
      ))}
    </section>
  )

  const body = (() => {
    switch (step.kind) {
      case "action": {
        const all = actionsOf(catalog)
        const specs = inputSpecsOf(step, catalog) ?? []
        return (
          <>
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
            {inputsOf(specs, step.inputs ?? {})}
          </>
        )
      }
      case "function": {
        const specs = inputSpecsOf(step, catalog) ?? []
        const fn = catalog.functions.find((one) => one.id === step.function)
        return (
          <>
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
            {fn?.effect === "write" ? null : (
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
            {inputsOf(specs, step.inputs ?? {})}
          </>
        )
      }
      case "ask":
        return (
          <>
            <Field label={t("bench.question")}>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={step.question}
                  onChange={(event) => set({ question: event.target.value })}
                />
              )}
            </Field>
            <ReferenceField
              label={t("bench.show")}
              value={step.show ?? ""}
              multiline
              groups={referenceGroupsOf(known)}
              known={(path) => known.some((one) => one.ref === path)}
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
              <ConditionField
                key={index}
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
            ))}
            <span className="flex flex-wrap gap-2">
              <Button
                variant="ghost"
                size="sm"
                icon={Plus}
                onClick={() => set({ cases: [...step.cases, { when: "", steps: [] }] })}
              >
                {t("bench.addCase")}
              </Button>
              {step.otherwise === undefined ? (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Plus}
                  onClick={() => set({ otherwise: [] })}
                >
                  {t("bench.addOtherwise")}
                </Button>
              ) : null}
            </span>
          </>
        )
      case "parallel":
        return (
          <>
            {step.branches.map((one, index) => (
              <Field key={index} label={t("bench.branch", { index: index + 1 })}>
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
            ))}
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
          </>
        )
      case "each":
        return (
          <>
            <ReferenceField
              label={t("bench.of")}
              value={step.of}
              groups={referenceGroupsOf(
                known.filter((one) => typeof one.type === "object" && "list" in one.type),
              )}
              known={(path) => known.some((one) => one.ref === path)}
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

  const outputs = Object.entries(last?.outputs ?? {})
  const parts =
    step.kind === "if"
      ? [
          ...step.cases.map((_, index) => index),
          ...(step.otherwise === undefined ? [] : [step.cases.length]),
        ]
      : step.kind === "parallel"
        ? step.branches.map((_, index) => index)
        : step.kind === "each" || step.kind === "repeat"
          ? [0]
          : []

  return (
    <div className="flex flex-col gap-4" data-step={step.id}>
      {within.length === 0 ? null : (
        <nav
          aria-label={t("bench.within")}
          className="flex flex-wrap items-center gap-1 text-small"
        >
          <span className="text-tertiary">{t("bench.within")}</span>
          {within.map((block) => (
            <Button key={block.id} variant="ghost" size="sm" onClick={() => onOpen(block.id)}>
              {block.label ?? block.id}
            </Button>
          ))}
        </nav>
      )}
      <Field label={t("bench.stepLabel")}>
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={step.label ?? ""}
            placeholder={step.id}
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
      {issues.length === 0 ? null : (
        <ul className="flex flex-col gap-1">
          {issues.map((issue, index) => (
            <li key={index} className="flex items-center gap-2 text-small text-danger">
              <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
              <TextView text={issue} />
            </li>
          ))}
        </ul>
      )}
      {notes}
      {body}
      {parts.length === 0 ? null : (
        <span className="flex flex-wrap gap-2">
          {parts.map((part) => (
            <Button
              key={part}
              variant="secondary"
              size="sm"
              icon={CornerDownRight}
              onClick={() => onAddInside(part)}
            >
              {parts.length === 1
                ? t("bench.addHere")
                : `${t("bench.addHere")} · ${
                    step.kind === "if" && part === step.cases.length
                      ? t("bench.otherwise")
                      : step.kind === "if"
                        ? t("bench.case", { index: part + 1 })
                        : t("bench.branch", { index: part + 1 })
                  }`}
            </Button>
          ))}
        </span>
      )}
      {outputs.length === 0 ? null : (
        <section className="flex flex-col gap-1.5" aria-label={t("bench.gave")}>
          <h4 className="text-caption font-medium text-tertiary uppercase">{t("bench.gave")}</h4>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-small">
            {outputs.map(([name, one]) => (
              <div key={name} className="contents">
                <dt className="text-secondary">{name}</dt>
                <dd
                  className="truncate text-primary"
                  title={one.value === null ? "" : textOf(one.value)}
                >
                  {one.value === null ? "—" : textOf(one.value)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {step.kind === "action" || step.kind === "function" ? (
        <Field label={t("bench.ifFails")}>
          {() => (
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
          )}
        </Field>
      ) : null}
      {actions}
    </div>
  )
}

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

/** A badge for a kind of step. */
export const KindBadge = ({ step }: { readonly step: Step }) => {
  const text = useText()
  return <Badge tone="neutral">{text(WorkflowsMessages.text(`step.${step.kind}`))}</Badge>
}
