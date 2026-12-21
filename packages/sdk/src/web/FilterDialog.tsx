import { type Cause, Exit } from "effect"
import { ListFilter, Plus, SlidersHorizontal, Trash2, X } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import {
  addAt,
  type ConditionType,
  condition,
  type FilterCondition,
  type FilterDraft,
  type FilterGrammar,
  type FilterGroup,
  type FilterNode,
  fieldOf,
  filterOfDraft,
  MAX_DEPTH,
  type NodePath,
  newGroup,
  removeAt,
  replaceAt,
  type Text,
  withField,
  withText,
  withTree,
} from "../contracts/index.ts"
import { TextView, useT } from "../i18n/react.tsx"
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  Field,
  IconButton,
  Input,
  Select,
  type SelectOption,
  Textarea,
} from "../ui/index.ts"
import { causeTextOf } from "./client.ts"
import { SdkWebMessages } from "./messages.ts"

/** How the plugin names its fields and their values in the editor. */
export interface FilterWords {
  /** A field's name ("Reviewer"). */
  readonly field: (field: string) => string
  /** A value of a `choice` field ("Failed"); the value itself otherwise. */
  readonly choice?: ((field: string, value: string) => string) | undefined
  /** What a field's value looks like ("group/project"); none otherwise. */
  readonly placeholder?: ((field: string) => string) | undefined
}

/** The comparisons a condition offers, by the type of its field. */
type OpChoice = "is" | "isNot" | "gt" | "lt" | "yes" | "no"

const opsOf = (type: ConditionType): ReadonlyArray<OpChoice> =>
  type === "flag" ? ["yes", "no"] : type === "number" ? ["is", "gt", "lt"] : ["is", "isNot"]

const opOf = (type: ConditionType, node: FilterCondition): OpChoice => {
  if (type === "flag") return node.not ? "no" : "yes"
  if (type === "number") return node.op === "gt" ? "gt" : node.op === "lt" ? "lt" : "is"
  return node.not ? "isNot" : "is"
}

const withOp = (node: FilterCondition, op: OpChoice): FilterCondition => {
  switch (op) {
    case "yes":
    case "no":
      return { ...node, not: op === "no" }
    case "gt":
    case "lt":
      return { ...node, op, not: false }
    case "isNot":
      return { ...node, op: "is", not: true }
    default:
      return { ...node, op: "is", not: false }
  }
}

/** The words of a comparison: "has" for a label, "contains" for a text. */
const opKey = (type: ConditionType, op: OpChoice) => {
  switch (op) {
    case "yes":
      return "filterEditor.op.yes" as const
    case "no":
      return "filterEditor.op.no" as const
    case "gt":
      return "filterEditor.op.more" as const
    case "lt":
      return "filterEditor.op.less" as const
    case "is":
      return type === "number"
        ? ("filterEditor.op.equals" as const)
        : type === "label"
          ? ("filterEditor.op.has" as const)
          : type === "contains"
            ? ("filterEditor.op.contains" as const)
            : ("filterEditor.op.is" as const)
    default:
      return type === "label"
        ? ("filterEditor.op.hasNot" as const)
        : type === "contains"
          ? ("filterEditor.op.lacks" as const)
          : ("filterEditor.op.isNot" as const)
  }
}

interface EditorContext {
  readonly grammar: FilterGrammar
  readonly words: FilterWords
  readonly suggestions: (field: string) => ReadonlyArray<string>
  /** The field a new condition starts on. */
  readonly firstField: string
}

const ConditionRow = ({
  node,
  onChange,
  onRemove,
  context,
}: {
  readonly node: FilterCondition
  readonly onChange: (node: FilterCondition) => void
  readonly onRemove: () => void
  readonly context: EditorContext
}) => {
  const t = useT(SdkWebMessages)
  const listId = useId()
  const { grammar, words } = context
  const field = fieldOf(grammar, node.field)
  const type = field?.type ?? "contains"
  const choices = field?.choices
  // `me` is always offered for a person: the person themselves.
  const offered =
    type === "person" ? ["me", ...context.suggestions(node.field)] : context.suggestions(node.field)
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="filter-condition">
      <Select
        size="sm"
        aria-label={t("filterEditor.field")}
        className="w-44"
        value={node.field}
        onChange={(next) => onChange(withField(grammar, node, next))}
        options={grammar.fields.map(
          (one): SelectOption<string> => ({ value: one.name, label: words.field(one.name) }),
        )}
      />
      <Select
        size="sm"
        aria-label={t("filterEditor.operator")}
        className="w-36"
        value={opOf(type, node)}
        onChange={(op) => onChange(withOp(node, op))}
        options={opsOf(type).map((op) => ({ value: op, label: t(opKey(type, op)) }))}
      />
      {type === "flag" ? null : choices !== undefined ? (
        <Select
          size="sm"
          aria-label={t("filterEditor.value")}
          className="min-w-40 flex-1"
          value={choices.includes(node.value) ? node.value : null}
          onChange={(value) => onChange({ ...node, value })}
          options={choices.map((value) => ({
            value,
            label: words.choice?.(node.field, value) ?? value,
          }))}
        />
      ) : (
        <>
          <Input
            size="sm"
            aria-label={t("filterEditor.value")}
            className="min-w-40 flex-1"
            type={type === "number" ? "number" : "text"}
            min={type === "number" ? 0 : undefined}
            value={node.value}
            placeholder={words.placeholder?.(node.field)}
            list={offered.length === 0 ? undefined : listId}
            onChange={(event) => onChange({ ...node, value: event.target.value })}
          />
          {offered.length === 0 ? null : (
            <datalist id={listId}>
              {offered.map((one) => (
                <option key={one} value={one} />
              ))}
            </datalist>
          )}
        </>
      )}
      <IconButton size="sm" icon={X} label={t("filterEditor.removeCondition")} onClick={onRemove} />
    </div>
  )
}

const GroupEditor = ({
  group,
  path,
  tree,
  onTree,
  context,
  empty,
}: {
  readonly group: FilterGroup
  readonly path: NodePath
  readonly tree: FilterGroup
  readonly onTree: (tree: FilterGroup) => void
  readonly context: EditorContext
  readonly empty: string
}) => {
  const t = useT(SdkWebMessages)
  const top = path.length === 0
  const nodeAt = (index: number, node: FilterNode) => {
    const at = [...path, index]
    return node._tag === "Condition" ? (
      <ConditionRow
        key={at.join(".")}
        node={node}
        context={context}
        onChange={(next) => onTree(replaceAt(tree, at, next))}
        onRemove={() => onTree(removeAt(tree, at))}
      />
    ) : (
      <GroupEditor
        key={at.join(".")}
        group={node}
        path={at}
        tree={tree}
        onTree={onTree}
        context={context}
        empty={empty}
      />
    )
  }
  return (
    <div
      className={
        top
          ? "flex flex-col gap-2.5"
          : "flex flex-col gap-2.5 rounded-lg border border-default bg-sunken/60 p-3"
      }
      data-testid={top ? "filter-conditions" : "filter-group"}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Select
          size="sm"
          aria-label={t("filterEditor.match")}
          className="w-64"
          value={group.op}
          onChange={(op) => onTree(replaceAt(tree, path, { ...group, op }))}
          options={[
            { value: "and" as const, label: t("filterEditor.all") },
            { value: "or" as const, label: t("filterEditor.any") },
          ]}
        />
        <Checkbox
          checked={group.not}
          onChange={() => onTree(replaceAt(tree, path, { ...group, not: !group.not }))}
          label={t("filterEditor.exclude")}
        />
        {top ? null : (
          <IconButton
            size="sm"
            icon={Trash2}
            label={t("filterEditor.removeGroup")}
            className="ml-auto"
            onClick={() => onTree(removeAt(tree, path))}
          />
        )}
      </div>
      {group.items.length === 0 && top ? <p className="text-small text-tertiary">{empty}</p> : null}
      {group.items.map((node, index) => nodeAt(index, node))}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="ghost"
          size="sm"
          icon={Plus}
          onClick={() => onTree(addAt(tree, path, condition(context.grammar, context.firstField)))}
        >
          {t("filterEditor.addCondition")}
        </Button>
        {path.length >= MAX_DEPTH ? null : (
          <Button
            variant="ghost"
            size="sm"
            icon={Plus}
            onClick={() => onTree(addAt(tree, path, newGroup(context.grammar, context.firstField)))}
          >
            {t("filterEditor.addGroup")}
          </Button>
        )}
      </div>
    </div>
  )
}

export interface ConditionsFieldProps {
  readonly grammar: FilterGrammar
  readonly words: FilterWords
  /** The conditions, as a tree: the top group joins them by AND or OR. */
  readonly value: FilterGroup
  readonly onChange: (value: FilterGroup) => void
  /** The field a new condition starts on. */
  readonly firstField: string
  /** What the value field offers as I type, by field. */
  readonly suggestions?: ((field: string) => ReadonlyArray<string>) | undefined
  /** Said while it has no condition. */
  readonly empty: string
}

/**
 * The group editor of `FilterDialog` alone, for a form of its own (a step's `If`, `Repeat` or
 * `Wait until`): conditions on the grammar's fields, in groups joined by AND or OR, each negated
 * or not. A field's name may hold dots and digits (`review.findings.count`). What it holds is the
 * tree as I build it: `completeFilter` leaves out what is not filled yet, `printFilter` writes it.
 */
export const ConditionsField = ({
  grammar,
  words,
  value,
  onChange,
  firstField,
  suggestions = () => [],
  empty,
}: ConditionsFieldProps) => (
  <GroupEditor
    group={value}
    path={[]}
    tree={value}
    onTree={onChange}
    context={{ grammar, words, suggestions, firstField }}
    empty={empty}
  />
)

/** What a view or a filter saves: its id (`null` for a new one), its name, its filter as text. */
export interface FilterSave {
  readonly id: string | null
  readonly name: string
  readonly filter: string
}

export interface FilterDialogProps<A> {
  /**
   * `view`: a list of its own, a place in the views' column. `filter`: conditions that narrow
   * whichever view shows ("Advanced filters").
   */
  readonly what: "view" | "filter"
  readonly grammar: FilterGrammar
  readonly words: FilterWords
  readonly initial: FilterDraft
  /** The field a new condition starts on. */
  readonly firstField: string
  /** What the value field offers as I type, by field (the projects, the people, the labels read). */
  readonly suggestions?: ((field: string) => ReadonlyArray<string>) | undefined
  /** Under the title: what it shows, in the plugin's words. */
  readonly description: string
  /** The placeholder of the name. */
  readonly namePlaceholder?: string | undefined
  /** Under the text field: an example in the plugin's fields. */
  readonly textHelp?: string | undefined
  /** Said while it has no condition. */
  readonly empty: string
  /** How many pass it now, given what it reads (`null` while the text does not). */
  readonly preview: (filter: FilterGroup | null) => ReactNode
  /** Under the preview. */
  readonly previewHelp?: string | undefined
  /** Said in the confirmation of its removal. */
  readonly deleteWarning?: string | undefined
  readonly onSave: (input: FilterSave) => Promise<Exit.Exit<A, unknown>>
  readonly onSaved: (saved: A) => void
  /** Offered on one that exists. */
  readonly onDelete?: ((id: string) => Promise<Exit.Exit<unknown, unknown>>) | undefined
  readonly onDeleted?: (() => void) | undefined
  readonly onClose: () => void
}

/**
 * The editor of a view or a filter the person makes, for every plugin that has
 * a language of conditions (`FilterGrammar`): its name, its conditions in groups joined by AND or
 * OR, the same filter as text, each following the other, and how many pass it now.
 */
export const FilterDialog = <A,>({
  what,
  grammar,
  words,
  initial,
  firstField,
  suggestions = () => [],
  description,
  namePlaceholder,
  textHelp,
  empty,
  preview,
  previewHelp,
  deleteWarning,
  onSave,
  onSaved,
  onDelete,
  onDeleted,
  onClose,
}: FilterDialogProps<A>) => {
  const t = useT(SdkWebMessages)
  const [draft, setDraft] = useState(initial)
  const [failure, setFailure] = useState<Text | null>(null)
  const [pending, setPending] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [nameShown, setNameShown] = useState(false)
  const filter = filterOfDraft(grammar, draft)
  const dirty =
    draft.name !== initial.name || draft.text !== initial.text || draft.tree !== initial.tree
  const nameMissing = draft.name.trim() === ""
  const view = what === "view"
  const submit = async () => {
    setNameShown(true)
    if (nameMissing || filter === null) return
    setPending(true)
    setFailure(null)
    const exit = await onSave({ id: draft.id, name: draft.name, filter: draft.text })
    setPending(false)
    if (Exit.isSuccess(exit)) onSaved(exit.value)
    else setFailure(causeTextOf(exit.cause))
  }
  const Tile = view ? ListFilter : SlidersHorizontal
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        size="lg"
        dirty={dirty}
        tile={<Tile aria-hidden className="size-5 text-accent" />}
        title={
          draft.id === null
            ? t(view ? "filterEditor.newView" : "filterEditor.newFilter")
            : t(view ? "filterEditor.editView" : "filterEditor.editFilter")
        }
        description={description}
        footerStatus={
          failure !== null ? (
            <span className="text-small text-danger" role="alert">
              <TextView text={failure} />
            </span>
          ) : draft.id === null || onDelete === undefined ? null : (
            <Button variant="ghost" size="sm" icon={Trash2} onClick={() => setConfirming(true)}>
              {t(view ? "filterEditor.deleteView" : "filterEditor.deleteFilter")}
            </Button>
          )
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("filterEditor.cancel")}
            </Button>
            <Button
              variant="primary"
              pending={pending}
              disabled={filter === null}
              onClick={() => void submit()}
            >
              {t("filterEditor.save")}
            </Button>
          </>
        }
      >
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <Field
            label={t("filterEditor.name")}
            required
            error={nameShown && nameMissing ? t("filterEditor.nameNeeded") : undefined}
          >
            {(ids) => (
              <Input
                {...ids}
                value={draft.name}
                maxLength={60}
                placeholder={namePlaceholder}
                invalid={nameShown && nameMissing}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            )}
          </Field>
          <section className="flex flex-col gap-2" aria-label={t("filterEditor.conditions")}>
            <h3 className="text-body font-medium text-primary">{t("filterEditor.conditions")}</h3>
            <ConditionsField
              grammar={grammar}
              words={words}
              value={draft.tree}
              onChange={(tree) => setDraft(withTree(grammar, draft, tree))}
              firstField={firstField}
              suggestions={suggestions}
              empty={empty}
            />
          </section>
          <Field
            label={t("filterEditor.text")}
            help={textHelp}
            error={draft.error === null ? undefined : <TextView text={draft.error.message} />}
          >
            {(ids) => (
              <Textarea
                {...ids}
                mono
                autosize={{ minRows: 2, maxRows: 6 }}
                spellCheck={false}
                value={draft.text}
                invalid={draft.error !== null}
                onChange={(event) => setDraft(withText(grammar, draft, event.target.value))}
              />
            )}
          </Field>
          <div className="flex flex-col gap-0.5 rounded-lg bg-sunken px-3 py-2" aria-live="polite">
            <p className="text-body font-medium text-primary" data-testid="filter-preview">
              {preview(filter)}
            </p>
            {previewHelp === undefined ? null : (
              <p className="text-small text-secondary">{previewHelp}</p>
            )}
          </div>
        </form>
      </Dialog>
      {draft.id === null || onDelete === undefined ? null : (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          tone="danger"
          title={t(view ? "filterEditor.deleteView" : "filterEditor.deleteFilter")}
          body={[
            t(view ? "filterEditor.deleteViewConfirm" : "filterEditor.deleteFilterConfirm", {
              name: initial.name,
            }),
            deleteWarning,
          ]
            .filter((one) => one !== undefined)
            .join(" ")}
          confirmLabel={t(view ? "filterEditor.deleteView" : "filterEditor.deleteFilter")}
          onConfirm={async () => {
            const id = draft.id
            if (id === null) return
            const exit = await onDelete(id)
            if (Exit.isFailure(exit)) throw exit.cause
            onDeleted?.()
          }}
          describeError={(cause) => <TextView text={causeTextOf(cause as Cause.Cause<unknown>)} />}
        />
      )}
    </>
  )
}
