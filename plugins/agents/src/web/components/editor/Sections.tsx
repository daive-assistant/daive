import {
  CHECK_SECONDS,
  CHECKS_AT_MOST,
  type CheckSpec,
  type Effort,
  effectsText,
  type InputSpec,
  type Issue,
  isLiteral,
  issueText,
  literal,
  type OperationInfo,
  restrictedTo,
  type SessionToolInfo,
  type TargetKindInfo,
  WORKSPACE_SOURCE_FIELDS,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  CodeEditor,
  Combobox,
  EditorBar,
  Field,
  IconButton,
  Input,
  List,
  movedTo,
  RadioGroup,
  Select,
  Switch,
} from "@daive/sdk/ui"
import {
  BindingsEditor,
  ButtonLookField,
  OutputEditor,
  RecommendedStages,
  SessionToolsPicker,
  WorkspacesField,
} from "@daive/sdk/web"
import { Info, Plus, ShieldAlert, TriangleAlert, X } from "lucide-react"
import { type ReactNode, type RefObject, useId, useRef, useState } from "react"
import { AgentMessages } from "../../../messages.ts"
import { type Autonomy, MODELS, nameOf } from "../../../shared/document.ts"
import { subagentStandingOf } from "../../../shared/subagent.ts"
import {
  addCheck,
  autonomyOf,
  checksOf,
  countsOf,
  type Draft,
  declareInputs,
  inputNameProblem,
  insertAt,
  placementOf,
  removeCheck,
  removeInput,
  reorderChecks,
  repairsOf,
  setAutonomy,
  setButton,
  setEffects,
  setEffort,
  setField,
  setLabel,
  setModel,
  setName,
  setOutput,
  setPlacement,
  setRepair,
  setTools,
  setTurns,
  typedCheckName,
  typedInputName,
  undeclaredOf,
  updateCheck,
  updateInput,
  usageOf,
  withBindings,
} from "../../model/editor.ts"
import {
  isSimpleType,
  kindWords,
  SIMPLE_TYPES,
  type SimpleType,
  useKindLabel,
  useModelLabel,
} from "../labels.ts"
import { Anchor, EffortBars, EMPTY_BOX, Hint, Issues, PlaceholderChip } from "./parts.tsx"

/** What every section of the editor works with. */
export interface SectionProps {
  readonly draft: Draft
  /** A change of the person: `field` is touched (its issues show from now on). */
  readonly change: (next: Draft, field: string) => void
  readonly touch: (field: string) => void
  /** The issues shown now, by the element they are under (`anchorOf`). */
  readonly issues: ReadonlyMap<string, ReadonlyArray<Issue>>
  /** What depends on the plugins of the project, by path: never in the way of a save. */
  readonly environment: ReadonlyArray<Issue>
  readonly kinds: ReadonlyArray<TargetKindInfo>
  readonly operations: ReadonlyArray<OperationInfo>
  /** The tools plugins offer to actions, named in `tools` like operations. */
  readonly offered: ReadonlyArray<SessionToolInfo>
}

/** The issues of a field as one line, for a `Field`'s `error` (a paragraph). */
const issueLine = (issues: ReadonlyArray<Issue> | undefined) =>
  issues === undefined || issues.length === 0
    ? undefined
    : issues.map((issue, index) => (
        <span key={`${issue.code}-${index}`}>
          {index === 0 ? null : " "}
          <TextView text={issueText(issue)} />
        </span>
      ))

const UNKNOWN_INPUT = `${AgentMessages.namespace}.issue.unknownInput`

// ── Identity ───────────────────────────────────────────────────────────────────────────────

export const IdentitySection = ({ draft, change, touch, issues }: SectionProps) => {
  const t = useT(AgentMessages)
  const id = useId()
  const document = draft.document
  const nameIssues = issues.get("name")
  const renamed =
    draft.previous !== null && document.name !== draft.previous && document.name.trim() !== ""
  return (
    <>
      <Anchor field="label">
        <Field
          label={t("field.label")}
          help={t("field.labelHelp")}
          error={issueLine(issues.get("label"))}
        >
          {(ids) => (
            <Input
              id={ids.id}
              size="lg"
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              value={document.label}
              placeholder={t("field.labelPlaceholder")}
              autoFocus={draft.previous === null}
              // Touched by a change only: focused at once, it must not turn red at the first
              // click elsewhere, before anything was typed.
              onChange={(event) => change(setLabel(draft, event.target.value), "label")}
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="description">
        <Field label={t("field.description")} help={t("field.descriptionHelp")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={document.description}
              placeholder={t("field.descriptionPlaceholder")}
              onChange={(event) =>
                change(setField(draft, "description", event.target.value), "description")
              }
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="name" className="flex flex-col gap-2">
        <label htmlFor={id} className="text-body font-medium text-primary">
          {t("field.key")}
        </label>
        <div
          data-invalid={nameIssues === undefined ? undefined : ""}
          className="flex h-10 items-center overflow-hidden rounded-lg border border-field-line bg-field font-mono text-body transition-[border-color,box-shadow] duration-fast focus-within:border-focus focus-within:ring-4 focus-within:ring-focus/15 data-invalid:border-danger-line"
        >
          <span className="flex h-full items-center border-r border-subtle bg-sunken/60 px-3 text-tertiary select-none">
            agents/
          </span>
          <input
            id={id}
            value={document.name}
            onChange={(event) => change(setName(draft, event.target.value), "name")}
            onBlur={() => touch("name")}
            placeholder={nameOf(t("field.labelPlaceholder"))}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={nameIssues === undefined ? undefined : true}
            aria-describedby={`${id}-hint ${id}-issues`}
            className="h-full min-w-0 flex-1 bg-transparent px-3 text-primary outline-hidden placeholder:text-disabled"
          />
          <span className="flex h-full items-center border-l border-subtle bg-sunken/60 px-3 text-tertiary select-none">
            .json
          </span>
        </div>
        <Hint id={`${id}-hint`}>
          {t("field.nameHelp")}
          {draft.keyFollowsLabel && draft.previous === null ? (
            <span className="ml-1.5 text-tertiary">· {t("field.keyFollows")}</span>
          ) : null}
        </Hint>
        <Issues id={`${id}-issues`} issues={nameIssues} />
        {renamed && draft.previous !== null ? (
          <Banner tone="info" icon={Info}>
            <span className="flex flex-col gap-1">
              <span>{t("editor.renamed")}</span>
              <span className="flex flex-wrap items-center gap-1.5">
                <code className="rounded-sm bg-sunken px-1 font-mono text-[12px] text-primary">
                  agents/{draft.previous}.json
                </code>
                <span aria-hidden className="text-tertiary">
                  →
                </span>
                <code className="rounded-sm bg-sunken px-1 font-mono text-[12px] text-primary">
                  agents/{document.name}.json
                </code>
              </span>
            </span>
          </Banner>
        ) : null}
      </Anchor>
      <Anchor field="button">
        <ButtonLookField
          value={document.button}
          name={document.label.trim() === "" ? document.name : document.label}
          onChange={(button) => change(setButton(draft, button), "button")}
        />
      </Anchor>
    </>
  )
}

// ── Inputs ─────────────────────────────────────────────────────────────────────────────────

const InputRow = ({
  input,
  index,
  props,
}: {
  readonly input: InputSpec
  readonly index: number
  readonly props: SectionProps
}) => {
  const t = useT(AgentMessages)
  const text = useText()
  const kindLabel = useKindLabel(props.kinds)
  const { draft, change, issues } = props
  const document = draft.document
  const [renaming, setRenaming] = useState(false)
  const count = usageOf(document).get(input.name) ?? 0
  const nameIssues = issues.get(`inputs.${index}.name`)
  const labelIssues = issues.get(`inputs.${index}.label`)
  const target =
    typeof input.type === "object" && "target" in input.type ? input.type.target : undefined
  const typeValue: SimpleType | "other" | "target" = isSimpleType(input.type)
    ? input.type
    : target !== undefined
      ? "target"
      : "other"
  // Where its value comes from, on each kind that fills it: a field of the target, of the
  // workspace, or typed at launch.
  const sources = document.bindings.flatMap((binding) => {
    const source = binding.inputs?.[input.name]
    if (source === undefined) return []
    const info = props.kinds.find((one) => one.kind === binding.kind)
    const where =
      source.from === "target"
        ? source.field === undefined
          ? t("targets.itself")
          : (() => {
              const field = info?.fields.find((one) => one.name === source.field)
              return field === undefined ? source.field : text(field.label)
            })()
        : source.from === "workspace"
          ? (() => {
              const field = WORKSPACE_SOURCE_FIELDS.find((one) => one.name === source.field)
              return field === undefined ? source.field : text(field.label)
            })()
          : JSON.stringify(source.value)
    return [document.bindings.length > 1 ? `${kindLabel(binding.kind)} · ${where}` : where]
  })
  const source = sources.length > 0 ? `← ${sources.join(", ")}` : t("inputs.typedAtLaunch")
  return (
    <li className="flex flex-col gap-1.5 px-3 py-2">
      <div className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_minmax(0,10rem)_auto_auto] items-center gap-2">
        <Anchor field={`inputs.${index}.name`} className="min-w-0">
          {renaming ? (
            <input
              // biome-ignore lint/a11y/noAutofocus: opened by a click on the chip, to type at once
              autoFocus
              aria-label={t("inputs.rename", { name: input.name })}
              defaultValue={input.name}
              onBlur={(event) => {
                setRenaming(false)
                const next = typedInputName(event.target.value.trim())
                if (next !== "" && next !== input.name)
                  change(updateInput(draft, index, { name: next }), `inputs.${index}.name`)
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur()
                if (event.key === "Escape") {
                  event.currentTarget.value = input.name
                  event.currentTarget.blur()
                }
              }}
              className="h-7 w-full rounded-md border border-focus bg-field px-2 font-mono text-[12px] text-primary outline-hidden ring-4 ring-focus/15"
            />
          ) : (
            <button
              type="button"
              onClick={() => setRenaming(true)}
              aria-label={t("inputs.rename", { name: input.name })}
              title={count === 0 ? t("inputs.unusedTitle") : t("inputs.used", { count })}
              className="flex max-w-full items-center gap-1 rounded-md focus-visible:outline-2 focus-visible:outline-focus"
            >
              <span className="min-w-0 truncate">
                <PlaceholderChip
                  name={input.name}
                  tone={nameIssues === undefined ? "violet" : "red"}
                />
              </span>
            </button>
          )}
        </Anchor>
        <Anchor field={`inputs.${index}.label`} className="min-w-0">
          <Input
            size="sm"
            aria-label={t("inputs.labelOf", { name: input.name })}
            invalid={labelIssues !== undefined}
            placeholder={t("inputs.label")}
            value={isLiteral(input.label) ? input.label.literal : text(input.label)}
            trailing={
              <span className="max-w-[55%] truncate text-[11px] text-tertiary" title={source}>
                {count === 0 ? (
                  <span className="mr-1.5 text-waiting" title={t("inputs.unusedTitle")}>
                    {t("inputs.unused")}
                  </span>
                ) : null}
                {source}
              </span>
            }
            onChange={(event) =>
              change(
                updateInput(draft, index, { label: literal(event.target.value) }),
                `inputs.${index}.label`,
              )
            }
          />
        </Anchor>
        <Select<SimpleType | "other" | "target">
          size="sm"
          aria-label={t("inputs.typeOf", { name: input.name })}
          className="w-full"
          value={typeValue}
          onChange={(value) => {
            if (value !== "other" && value !== "target")
              change(updateInput(draft, index, { type: value }), `inputs.${index}.type`)
          }}
          options={[
            ...SIMPLE_TYPES.map((type) => ({ value: type, label: t(`type.${type}`) })),
            ...(target === undefined
              ? []
              : [
                  {
                    value: "target" as const,
                    label: t("type.target", { kind: kindLabel(target) }),
                  },
                ]),
            ...(typeValue === "other" ? [{ value: "other" as const, label: t("type.other") }] : []),
          ]}
        />
        <Switch
          checked={input.required !== false}
          onChange={(required) =>
            change(updateInput(draft, index, { required }), `inputs.${index}.required`)
          }
          label={<span className="text-small text-secondary">{t("inputs.required")}</span>}
        />
        <IconButton
          icon={X}
          size="sm"
          label={t("inputs.remove", { name: input.name })}
          onClick={() => change(removeInput(draft, index), "inputs")}
        />
      </div>
      <Issues issues={[...(nameIssues ?? []), ...(labelIssues ?? [])]} />
    </li>
  )
}

export const InputsSection = (props: SectionProps) => {
  const t = useT(AgentMessages)
  const text = useText()
  const id = useId()
  const { draft, change } = props
  const document = draft.document
  const [typed, setTyped] = useState("")
  const candidate = typed.trim()
  const problem = inputNameProblem(candidate, document.inputs)
  const add = () => {
    if (candidate === "" || problem !== null) return
    change(declareInputs(draft, [candidate], props.kinds, text), "inputs")
    setTyped("")
  }
  return (
    <Anchor field="inputs" className="flex flex-col gap-3">
      {document.inputs.length === 0 ? (
        <p className={EMPTY_BOX}>{t("inputs.none")}</p>
      ) : (
        <ul
          aria-label={t("section.inputs")}
          className="divide-y divide-subtle rounded-xl border border-default"
        >
          {document.inputs.map((input, index) => (
            <InputRow key={`${input.name}-${index}`} input={input} index={index} props={props} />
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id={id}
          className="min-w-0 flex-1 font-mono"
          leading={<span className="font-mono text-disabled">{"{{"}</span>}
          value={typed}
          onChange={(event) => setTyped(typedInputName(event.target.value))}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return
            event.preventDefault()
            add()
          }}
          placeholder="branch"
          autoComplete="off"
          spellCheck={false}
          aria-label={t("inputs.newInput")}
          invalid={problem !== null}
          aria-describedby={`${id}-problem`}
        />
        <Button
          variant="secondary"
          icon={Plus}
          onClick={add}
          disabled={candidate === "" || problem !== null}
        >
          {t("inputs.addShort")}
        </Button>
      </div>
      {problem === null ? null : (
        <p id={`${id}-problem`} className="text-small text-danger">
          {t(`inputs.problem.${problem}`)}
        </p>
      )}
      <Issues issues={props.issues.get("inputs")} />
    </Anchor>
  )
}

// ── Targets ────────────────────────────────────────────────────────────────────────────────

export const TargetsSection = (props: SectionProps) => {
  const t = useT(AgentMessages)
  const { draft, change } = props
  const document = draft.document
  return (
    <Anchor field="bindings" className="flex flex-col gap-3">
      <BindingsEditor
        bindings={document.bindings}
        inputs={document.inputs}
        kinds={props.kinds}
        onChange={(bindings) => change(withBindings(draft, bindings), "bindings")}
        sentence={(kind) => t("targets.sentence", { kind })}
        none={t("targets.none")}
        noInputs={t("targets.noInputs")}
        inputChip={(name) => <PlaceholderChip name={name} />}
      />
      <Issues issues={props.issues.get("bindings")} />
      <WorkspacesField
        value={document.workspaces ?? []}
        onChange={(workspaces) =>
          change({ ...draft, document: restrictedTo(document, workspaces) }, "workspaces")
        }
      />
      <SubagentLine draft={draft} kinds={props.kinds} />
    </Anchor>
  )
}

/**
 * Whether the agent is offered as a subagent in the sessions that work on what it is bound to, or
 * why not: the same rule as the server's (`subagentStandingOf`).
 */
const SubagentLine = ({
  draft,
  kinds,
}: {
  readonly draft: Draft
  readonly kinds: ReadonlyArray<TargetKindInfo>
}) => {
  const t = useT(AgentMessages)
  const text = useText()
  const standing = subagentStandingOf(draft.document)
  if (standing._tag === "Unsourced") {
    return <Hint>{t("subscription.notOffered", { name: standing.input })}</Hint>
  }
  const named = standing.kinds.map((kind) => {
    if (kind === "*") return t("subscription.anyKind")
    const info = kinds.find((one) => one.kind === kind)
    return (info === undefined ? kindWords(kind) : text(info.plural)).toLowerCase()
  })
  return <Hint>{t("subscription.offered", { kinds: named.join(", ") })}</Hint>
}

// ── Recommendation ─────────────────────────────────────────────────────────────────────────

export const RecommendSection = (props: SectionProps) => {
  const t = useT(AgentMessages)
  const { draft, change } = props
  return (
    <Anchor field="recommend" className="flex flex-col gap-3">
      <RecommendedStages
        bindings={draft.document.bindings}
        kinds={props.kinds}
        onChange={(bindings) => change(withBindings(draft, bindings), "bindings")}
      />
      <Hint>{t("recommend.hint")}</Hint>
    </Anchor>
  )
}

// ── Placement ──────────────────────────────────────────────────────────────────────────────

export const PlacementSection = (props: SectionProps) => {
  const t = useT(AgentMessages)
  const { draft, change } = props
  const document = draft.document
  const placement = placementOf(document)
  const branched = document.bindings.some(
    (binding) => props.kinds.find((one) => one.kind === binding.kind)?.hasBranch === true,
  )
  return (
    <Anchor field="placement" className="flex flex-col gap-3">
      <RadioGroup
        aria-label={t("section.placement")}
        variant="cards"
        columns={3}
        value={placement._tag}
        onChange={(choice) =>
          change(
            setPlacement(
              draft,
              choice,
              choice === "Isolated"
                ? document.inputs.find((one) => one.type === "string" || one.type === "branch")
                    ?.name
                : undefined,
            ),
            "placement",
          )
        }
        options={[
          { value: "Here", label: t("placement.here"), description: t("placement.hereHelp") },
          {
            value: "Isolated",
            label: t("placement.isolated"),
            description: t("placement.isolatedHelp"),
          },
          {
            value: "TargetBranch",
            label: t("placement.targetBranch"),
            description: t("placement.targetBranchHelp"),
            disabledReason:
              branched || placement._tag === "TargetBranch"
                ? undefined
                : t("placement.targetBranchNone"),
          },
        ]}
      />
      {placement._tag !== "Isolated" ? null : (
        <div className="flex flex-wrap items-center gap-2 text-body text-primary">
          <span>{t("placement.isolatedName")}</span>
          <Select
            size="sm"
            className="w-56"
            aria-label={t("placement.isolatedName")}
            value={placement.name ?? "-"}
            onChange={(value) =>
              change(
                setPlacement(draft, "Isolated", value === "-" ? undefined : value),
                "placement",
              )
            }
            options={[
              { value: "-", label: t("placement.isolatedNameNone") },
              ...document.inputs.map((one) => ({ value: one.name, label: `{{ ${one.name} }}` })),
            ]}
          />
        </div>
      )}
      <Issues issues={props.issues.get("placement")} />
      <Hint>{t("placement.hint")}</Hint>
    </Anchor>
  )
}

// ── Instructions ───────────────────────────────────────────────────────────────────────────

export const InstructionsSection = ({
  editor,
  ...props
}: SectionProps & { readonly editor: RefObject<HTMLTextAreaElement | null> }) => {
  const t = useT(AgentMessages)
  const text = useText()
  const id = useId()
  const { draft, change, touch } = props
  const document = draft.document
  const counts = countsOf(document.instructions)
  const insert = (name: string) => {
    const area = editor.current
    const focused = area !== null && area === globalThis.document?.activeElement
    const start = focused ? area.selectionStart : document.instructions.length
    const end = focused ? area.selectionEnd : start
    const next = insertAt(document.instructions, start, end, name)
    change(setField(draft, "instructions", next.text), "instructions")
    requestAnimationFrame(() => {
      area?.focus()
      area?.setSelectionRange(next.caret, next.caret)
    })
  }
  const undeclared = undeclaredOf(document)
  const all = props.issues.get("instructions") ?? []
  // The undeclared inputs say it once, in the line under the editor, with the way to fix it.
  const own = all.filter((issue) => issue.code !== UNKNOWN_INPUT)
  // Red once its issue shows (touched, or a save tried); amber before.
  const flagged = all.some((issue) => issue.code === UNKNOWN_INPUT)
  return (
    <Anchor field="instructions" className="flex flex-col gap-2">
      {document.inputs.length === 0 ? null : (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-small text-secondary">{t("instructions.insert")}</span>
          {document.inputs.map((input) => (
            <button
              key={input.name}
              type="button"
              // Keeps the caret where it is in the instructions.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insert(input.name)}
              aria-label={t("instructions.insertOf", { name: input.name })}
              className="rounded-md transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-focus"
            >
              <PlaceholderChip name={input.name} />
            </button>
          ))}
        </div>
      )}
      <CodeEditor
        id={id}
        textareaRef={editor}
        value={document.instructions}
        onChange={(value) => change(setField(draft, "instructions", value), "instructions")}
        onBlur={() => touch("instructions")}
        placeholders={document.inputs.map((one) => one.name)}
        minLines={10}
        invalid={own.length > 0 || flagged}
        aria-label={t("section.instructions")}
        aria-describedby={`${id}-issues`}
        placeholder={t("instructions.placeholder")}
        header={<EditorBar file={t("instructions.file")} hint={t("instructions.hint")} />}
      />
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          {undeclared.length === 0 ? null : (
            <p
              className={`flex flex-wrap items-center gap-1.5 text-small ${flagged ? "text-danger" : "text-waiting"}`}
            >
              <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
              {t("instructions.undeclared", { count: undeclared.length })}
              {undeclared.map((name) => (
                <PlaceholderChip key={name} name={name} tone="red" />
              ))}
              <Button
                variant="link"
                size="sm"
                icon={Plus}
                onClick={() =>
                  change(declareInputs(draft, undeclared, props.kinds, text), "inputs")
                }
              >
                {t("inputs.declare")}
              </Button>
            </p>
          )}
          <Issues id={`${id}-issues`} issues={own} />
        </div>
        <span className="ml-auto shrink-0 text-[11px] text-tertiary tabular-nums">
          {t("instructions.counts", counts)}
        </span>
      </div>
      <Hint>{t("instructions.untrusted")}</Hint>
    </Anchor>
  )
}

// ── Model and effort ───────────────────────────────────────────────────────────────────────

const EFFORTS: ReadonlyArray<Effort> = ["low", "medium", "high", "xhigh", "max"]

const isAlias = (model: string | undefined) =>
  model === undefined || (MODELS as ReadonlyArray<string>).includes(model)

export const ModelSection = ({ draft, change, issues }: SectionProps) => {
  const t = useT(AgentMessages)
  const modelLabel = useModelLabel()
  const document = draft.document
  const [custom, setCustom] = useState(!isAlias(document.model))
  const modelValue = custom ? "other" : (document.model ?? "default")
  const effort = document.effort ?? null
  return (
    <Anchor field="model" className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body font-medium text-primary">{t("field.model")}</legend>
        <RadioGroup
          aria-label={t("field.model")}
          variant="cards"
          columns={5}
          value={modelValue}
          onChange={(value) => {
            if (value === "other") {
              setCustom(true)
              // An id to type: empty, it is an issue until typed.
              if (isAlias(document.model)) change(setModel(draft, ""), "model")
              return
            }
            setCustom(false)
            change(setModel(draft, value === "default" ? undefined : value), "model")
          }}
          options={[
            { value: "default", label: t("model.default"), description: t("model.defaultHelp") },
            ...MODELS.map((model) => ({
              value: model,
              label: modelLabel(model),
              description: t(`model.${model}Help`),
            })),
            { value: "other", label: t("model.other"), description: t("model.fullId") },
          ]}
        />
        {custom ? (
          <Input
            autoFocus
            className="font-mono"
            aria-label={t("model.id")}
            placeholder="claude-sonnet-4-5"
            spellCheck={false}
            autoComplete="off"
            value={document.model ?? ""}
            onChange={(event) => change(setModel(draft, event.target.value.trim()), "model")}
          />
        ) : null}
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-body font-medium text-primary">{t("field.effort")}</legend>
        <RadioGroup<Effort | "default">
          aria-label={t("field.effort")}
          variant="cards"
          columns={6}
          value={effort ?? "default"}
          onChange={(value) =>
            change(setEffort(draft, value === "default" ? null : value), "effort")
          }
          options={[
            // No bars: Claude Code's own effort, not a level of this scale.
            { value: "default", label: t("effort.default") },
            ...EFFORTS.map((level, index) => ({
              value: level,
              label: t(`effort.${level}`),
              aside: <EffortBars level={index + 1} />,
            })),
          ]}
        />
        <p className="mt-2.5 text-small text-secondary">
          {t(effort === null ? "effort.defaultHelp" : `effort.${effort}Help`)}
        </p>
      </fieldset>
      <Issues issues={issues.get("model")} />
    </Anchor>
  )
}

// ── Autonomy ───────────────────────────────────────────────────────────────────────────────

export const AutonomySection = ({ draft, change }: SectionProps) => {
  const t = useT(AgentMessages)
  const autonomy = autonomyOf(draft.document)
  return (
    <Anchor field="autonomy" className="flex flex-col gap-2.5">
      <RadioGroup<Autonomy>
        aria-label={t("section.autonomy")}
        variant="cards"
        columns={3}
        value={autonomy}
        onChange={(next) => change(setAutonomy(draft, next), "autonomy")}
        options={[
          { value: "ask", label: t("autonomy.ask"), description: t("autonomy.askHelp") },
          { value: "auto", label: t("autonomy.auto"), description: t("autonomy.autoHelp") },
          { value: "plan", label: t("autonomy.plan"), description: t("autonomy.planHelp") },
        ]}
      />
      {autonomy === "auto" ? (
        <p className="flex items-start gap-1.5 text-small text-waiting">
          <ShieldAlert aria-hidden className="mt-px size-3.5 shrink-0" />
          {t("autonomy.outsideNote")}
        </p>
      ) : null}
      <Hint>{t("autonomy.aloneNote")}</Hint>
    </Anchor>
  )
}

// ── What Claude can call ───────────────────────────────────────────────────────────────────

export const ToolsSection = (props: SectionProps) => {
  const t = useT(AgentMessages)
  const text = useText()
  const { draft, change } = props
  const tools = draft.document.tools ?? []
  const bound = new Set(draft.document.bindings.map((one) => one.kind))
  const offered = new Set(props.offered.map((one) => one.id))
  // The operations it names, and the ids nothing knows any more; the offered tools are the picker's.
  const named = tools.filter((id) => !offered.has(id))
  const labelOf = (id: string) => {
    const operation = props.operations.find((one) => one.id === id)
    return operation === undefined ? id : text(operation.label)
  }
  const suggested = props.operations.filter((one) => bound.has(one.kind) && !tools.includes(one.id))
  const others = props.operations.filter((one) => !bound.has(one.kind) && !tools.includes(one.id))
  const missing = props.environment.filter((issue) => (issue.at ?? "").startsWith("tools."))
  const add = (id: string) => change(setTools(draft, [...tools, id]), "tools")
  return (
    <Anchor field="tools" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold tracking-wide text-tertiary uppercase">
          {t("tools.operations")}
        </span>
        {named.length === 0 ? (
          tools.length === 0 ? (
            <p className={EMPTY_BOX}>{t("tools.none")}</p>
          ) : null
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label={t("tools.operations")}>
            {named.map((id) => {
              const operation = props.operations.find((one) => one.id === id)
              return (
                <li
                  key={id}
                  title={id}
                  className={
                    operation !== undefined
                      ? "inline-flex items-center gap-2 rounded-lg border border-working-line bg-selected py-1 pr-1 pl-2.5 text-[13px] text-primary"
                      : "inline-flex items-center gap-2 rounded-lg border border-waiting-line bg-waiting-soft py-1 pr-1 pl-2.5 text-[13px] text-waiting"
                  }
                >
                  {operation === undefined ? (
                    <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
                  ) : null}
                  {labelOf(id)}
                  {operation?.effect === "write" ? (
                    <span className="rounded-md bg-waiting-soft px-1.5 text-[11px] text-waiting">
                      {t("tools.asks")}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() =>
                      change(
                        setTools(
                          draft,
                          tools.filter((one) => one !== id),
                        ),
                        "tools",
                      )
                    }
                    aria-label={t("tools.remove", { name: labelOf(id) })}
                    className="rounded-md p-0.5 text-tertiary transition-colors hover:bg-raised hover:text-danger"
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {suggested.length === 0 && others.length === 0 ? null : (
          <div className="flex flex-wrap items-center gap-1.5">
            {suggested.length === 0 ? null : (
              <span className="text-small text-secondary">{t("tools.add")}</span>
            )}
            {suggested.map((operation) => (
              <button
                key={operation.id}
                type="button"
                title={operation.id}
                onClick={() => add(operation.id)}
                className="inline-flex items-center gap-1 rounded-md border border-dashed border-strong px-2 py-0.5 text-small text-secondary transition-colors hover:border-focus hover:text-accent focus-visible:outline-2 focus-visible:outline-focus"
              >
                <Plus aria-hidden className="size-3" />
                {text(operation.label)}
              </button>
            ))}
            {others.length === 0 ? null : (
              <Combobox
                className="w-56"
                size="sm"
                placeholder={t("tools.other")}
                aria-label={t("tools.other")}
                value={null}
                onChange={(id) => {
                  if (id !== null) add(id)
                }}
                options={others.map((one) => ({
                  value: one.id,
                  label: text(one.label),
                  description: one.id,
                }))}
              />
            )}
          </div>
        )}
      </div>
      <SessionToolsPicker
        selected={tools}
        onChange={(next) => change(setTools(draft, next), "tools")}
      />
      <Issues issues={[...(props.issues.get("tools") ?? []), ...missing]} />
    </Anchor>
  )
}

// ── Output ─────────────────────────────────────────────────────────────────────────────────

export const OutputSection = ({ draft, change, issues }: SectionProps) => {
  const t = useT(AgentMessages)
  const document = draft.document
  // Every issue about the output, wherever it shows: the form, then its fields.
  const outputIssues = [...issues.entries()]
    .filter(([anchor]) => anchor === "output" || anchor.startsWith("outputs"))
    .flatMap(([, list]) => list)
  return (
    <Anchor field="output" className="flex flex-col gap-3">
      <Banner tone="info" icon={Info}>
        {t("result.notice")}
      </Banner>
      <OutputEditor
        form={document.output}
        outputs={document.outputs ?? []}
        issues={outputIssues}
        onChange={(form, outputs) => change(setOutput(draft, form, outputs), "output")}
      />
    </Anchor>
  )
}

// ── Checks ─────────────────────────────────────────────────────────────────────────────────

/** One check: its grip, its name, its command, its timeout and its bin, each issue under it. */
const CheckRow = ({
  check,
  index,
  handle,
  props,
  onRemove,
}: {
  readonly check: CheckSpec
  readonly index: number
  readonly handle: ReactNode
  readonly props: SectionProps
  readonly onRemove: () => void
}) => {
  const t = useT(AgentMessages)
  const { draft, change, issues } = props
  const at = `checks.commands.${index}`
  const name = check.name === "" ? t("checks.unnamed") : check.name
  const rowIssues = [
    ...(issues.get(`${at}.name`) ?? []),
    ...(issues.get(`${at}.run`) ?? []),
    ...(issues.get(`${at}.timeout`) ?? []),
  ]
  return (
    <div className="flex flex-col gap-1.5 px-3 py-2">
      <div className="grid grid-cols-[1.5rem_minmax(0,8rem)_minmax(0,1fr)_6.5rem_auto] items-center gap-2">
        {handle ?? <span aria-hidden className="size-6" />}
        <Anchor field={`${at}.name`} className="min-w-0">
          <Input
            className="font-mono"
            aria-label={t("checks.nameOf", { n: index + 1 })}
            value={check.name}
            invalid={issues.has(`${at}.name`)}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) =>
              change(
                updateCheck(draft, index, { name: typedCheckName(event.target.value) }),
                `${at}.name`,
              )
            }
          />
        </Anchor>
        <Anchor field={`${at}.run`} className="min-w-0">
          <Input
            className="font-mono"
            aria-label={t("checks.runOf", { name })}
            placeholder={t("checks.runPlaceholder")}
            value={check.run}
            invalid={issues.has(`${at}.run`)}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) =>
              change(updateCheck(draft, index, { run: event.target.value }), `${at}.run`)
            }
          />
        </Anchor>
        <Anchor field={`${at}.timeout`} className="min-w-0">
          <Input
            type="number"
            inputMode="numeric"
            aria-label={t("checks.timeoutOf", { name })}
            placeholder={String(CHECK_SECONDS.default)}
            min={CHECK_SECONDS.min}
            max={CHECK_SECONDS.max}
            trailing={<span className="text-small text-tertiary">{t("checks.timeoutUnit")}</span>}
            value={check.timeout === undefined ? "" : String(check.timeout)}
            invalid={issues.has(`${at}.timeout`)}
            onChange={(event) =>
              change(updateCheck(draft, index, { timeout: event.target.value }), `${at}.timeout`)
            }
          />
        </Anchor>
        <IconButton size="sm" icon={X} label={t("checks.remove", { name })} onClick={onRemove} />
      </div>
      <Issues issues={rowIssues.length === 0 ? undefined : rowIssues} />
    </div>
  )
}

/**
 * « Checks »: the commands Daive runs once Claude says it is done, in an order I set (the grip,
 * `Alt+↑` and `Alt+↓`), five at most; whether a failure gives the work back once; and that they run with my rights. The key `checks` goes with the last one.
 */
export const ChecksSection = (props: SectionProps) => {
  const t = useT(AgentMessages)
  const { draft, change } = props
  const commands = checksOf(draft.document)
  // Each row keeps its key through a move or a removal: the focus follows the row, not its place.
  const seq = useRef(0)
  const keys = useRef<Array<string>>([])
  while (keys.current.length < commands.length) {
    seq.current += 1
    keys.current.push(`check-${seq.current}`)
  }
  if (keys.current.length > commands.length) keys.current = keys.current.slice(0, commands.length)
  const rows = commands.map((check, index) => ({
    key: keys.current[index] ?? `check-${index}`,
    check,
    index,
  }))
  const full = commands.length >= CHECKS_AT_MOST
  return (
    <Anchor field="checks" className="flex flex-col gap-3">
      {rows.length === 0 ? (
        <p className={EMPTY_BOX}>{t("checks.none")}</p>
      ) : (
        <List
          aria-label={t("checks.list")}
          items={rows}
          getKey={(row) => row.key}
          sortable={{
            nameOf: (row) => (row.check.name === "" ? t("checks.unnamed") : row.check.name),
            onMove: async (moving, to) => {
              const order = movedTo(
                rows.map((row) => row.key),
                moving,
                to.index,
              )
              keys.current = [...order]
              change(
                reorderChecks(
                  draft,
                  order.map((key) => rows.findIndex((row) => row.key === key)),
                ),
                "checks",
              )
              return null
            },
          }}
          renderRow={(row, { sort }) => (
            <CheckRow
              check={row.check}
              index={row.index}
              handle={sort?.handle ?? null}
              props={props}
              onRemove={() => {
                keys.current = keys.current.filter((key) => key !== row.key)
                change(removeCheck(draft, row.index), "checks")
              }}
            />
          )}
        />
      )}
      <div className="flex items-center justify-between gap-3">
        <Button
          variant="secondary"
          icon={Plus}
          disabled={full}
          onClick={() => change(addCheck(draft), "checks")}
        >
          {t("checks.add")}
        </Button>
        {rows.length === 0 ? null : (
          <span className="text-small text-tertiary tabular-nums">
            {t("checks.count", { n: commands.length, max: CHECKS_AT_MOST })}
          </span>
        )}
      </div>
      {rows.length === 0 ? null : (
        <Switch
          checked={repairsOf(draft.document)}
          onChange={(repair) => change(setRepair(draft, repair), "checks")}
          label={t("checks.repair")}
          description={t("checks.repairHelp")}
        />
      )}
      <p className="flex items-start gap-1.5 text-small text-warning">
        <ShieldAlert aria-hidden className="mt-px size-3.5 shrink-0" />
        <span>{t("checks.notSandbox")}</span>
      </p>
      <Issues issues={props.issues.get("checks")} />
    </Anchor>
  )
}

// ── Limits ─────────────────────────────────────────────────────────────────────────────────

export const LimitsSection = ({ draft, change, issues }: SectionProps) => {
  const t = useT(AgentMessages)
  const text = useText()
  const document = draft.document
  return (
    <Anchor field="limits" className="flex flex-col gap-5">
      <Field
        label={t("limits.turns")}
        help={t("limits.turnsHelp")}
        error={issueLine(issues.get("limits"))}
      >
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            type="number"
            inputMode="numeric"
            className="sm:max-w-[calc(50%-0.5rem)]"
            placeholder={t("limits.turnsPlaceholder")}
            trailing={<span className="text-small text-tertiary">{t("limits.unit")}</span>}
            value={document.limits?.turns === undefined ? "" : String(document.limits.turns)}
            onChange={(event) => change(setTurns(draft, event.target.value), "limits")}
          />
        )}
      </Field>
      <fieldset>
        <legend className="mb-2 text-body font-medium text-primary">{t("section.effects")}</legend>
        <RadioGroup
          aria-label={t("section.effects")}
          variant="cards"
          columns={3}
          value={document.effects ?? "local"}
          onChange={(effects) => change(setEffects(draft, effects), "effects")}
          options={[
            { value: "read", label: text(effectsText("read")), description: t("effects.readHelp") },
            {
              value: "local",
              label: text(effectsText("local")),
              description: t("effects.localHelp"),
            },
            {
              value: "external",
              label: text(effectsText("external")),
              description: t("effects.externalHelp"),
            },
          ]}
        />
      </fieldset>
      <Issues issues={issues.get("effects")} />
    </Anchor>
  )
}
