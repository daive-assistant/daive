import {
  bindingFor,
  type FieldType,
  type InputSourceTag,
  type InputSpec,
  isFileType,
  isLabelledRef,
  isListType,
  isRecordType,
  type Launchable,
  type LaunchPlan,
  literal,
  type ReadState,
  readKeyOf,
  roleOf,
  type ScalarType,
  type TargetSnapshot,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import type { FieldDescriptor } from "@daive/sdk/ui"
import { CatalogWebMessages } from "../messages.ts"

const text = CatalogWebMessages.text

const TEXT_KIND: Readonly<Record<string, "text" | "url" | "branch">> = {
  string: "text",
  url: "url",
  branch: "branch",
  path: "text",
  date: "text",
}

const choiceOptions = (choices: ReadonlyArray<string>, labels: InputSpec["choiceLabels"]) =>
  choices.map((value) => ({ value, label: labels?.[value] ?? literal(value) }))

/** The value of a picked list, as the read gave it: strings or labelled refs. */
const pickOptions = (value: Value) =>
  Array.isArray(value)
    ? value.flatMap((item) =>
        typeof item === "string"
          ? [{ value: item, label: literal(item) }]
          : isLabelledRef(item)
            ? [{ value: item.label, label: literal(item.label) }]
            : [],
      )
    : []

const SOURCE_KEYS: Readonly<Record<InputSourceTag, `source.${InputSourceTag}`>> = {
  typed: "source.typed",
  target: "source.target",
  workspace: "source.workspace",
  value: "source.value",
  default: "source.default",
  none: "source.none",
}

type Base = Omit<FieldDescriptor, "kind">

const scalarField = (base: Base, type: ScalarType, spec: InputSpec): FieldDescriptor => {
  if (typeof type === "object") {
    return "choice" in type
      ? { ...base, kind: "select", options: choiceOptions(type.choice, spec.choiceLabels) }
      : { ...base, kind: "text" }
  }
  if (type === "number") return { ...base, kind: "number" }
  if (type === "boolean") return { ...base, kind: "toggle" }
  if (type === "markdown") return { ...base, kind: "markdown" }
  if (type === "text" || spec.multiline === true) return { ...base, kind: "multiline" }
  return { ...base, kind: TEXT_KIND[type] ?? "text" }
}

const listField = (
  base: Base,
  item: ScalarType,
  spec: InputSpec,
  picked: Value | null,
): FieldDescriptor => {
  if (picked !== null) return { ...base, kind: "pick", options: pickOptions(picked), many: true }
  if (typeof item === "object" && "choice" in item) {
    return {
      ...base,
      kind: "pick",
      options: choiceOptions(item.choice, spec.choiceLabels),
      many: true,
    }
  }
  return { ...base, kind: "list", item: item === "branch" ? "branch" : "text" }
}

/** The options of a pick input: the value of the field read it waits on, once done. */
const pickedOf = (
  launchable: Launchable,
  plan: LaunchPlan,
  targets: ReadonlyArray<TargetSnapshot>,
  reads: Readonly<Record<string, ReadState>>,
  name: string,
): Value | null => {
  const binding = launchable.bindings.find((one) => plan.role !== null && roleOf(one) === plan.role)
  const source = binding?.inputs?.[name]
  const [target] = targets
  if (source?.from !== "target" || source.pick !== true || target === undefined) return null
  if (source.field === undefined) return null
  const read = reads[readKeyOf({ _tag: "Field", target: target.ref, field: source.field })]
  return read?._tag === "Done" ? read.value : []
}

/** A target, or a list of targets, of some kind. */
const isTargetType = (type: FieldType): boolean => {
  const scalar = isListType(type) ? type.list : type
  return typeof scalar === "object" && "target" in scalar
}

/**
 * Where a prefilled value comes from: the target's field by its label ("Source branch"), as the
 * dialog names the target once, above; else the source's word ("from the workspace").
 */
const sourceOf = (
  launchable: Launchable,
  targets: ReadonlyArray<TargetSnapshot>,
  name: string,
  source: InputSourceTag,
  fieldLabel: (kind: string, field: string) => Text | null,
): Text => {
  const [target] = targets
  if (source === "target" && target !== undefined) {
    const bound = bindingFor(launchable, target.ref.kind)?.inputs?.[name]
    if (bound?.from === "target" && bound.field !== undefined) {
      return fieldLabel(target.ref.kind, bound.field) ?? literal(bound.field)
    }
  }
  return text(SOURCE_KEYS[source])
}

/** Empty, as the dialog shows a value. */
const isEmptyValue = (value: Value | undefined): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0)

/**
 * The fields of the dialog, one per input the plan shows. The target it runs on is not asked.
 * Each has, prefilled, where its value comes from; they come in two groups, "From the target" and
 * "To fill in". A read under way or failed shows on the field; a required one still empty is
 * marked. A record or a file has no form here: a run's step or an operation gives it.
 */
export const fieldsOf = (
  launchable: Launchable,
  plan: LaunchPlan,
  targets: ReadonlyArray<TargetSnapshot>,
  reads: Readonly<Record<string, ReadState>>,
  /** A target field's label, from the catalog's kinds. */
  fieldLabel: (kind: string, field: string) => Text | null = () => null,
): ReadonlyArray<FieldDescriptor> =>
  launchable.inputs.flatMap((spec): ReadonlyArray<FieldDescriptor> => {
    const planned = plan.inputs.find((one) => one.name === spec.name)
    const type: FieldType = spec.type
    // The target the action runs on: the dialog says it once, under its title, not as a field.
    if (planned?.source === "target" && isTargetType(type)) return []
    if (isRecordType(type) || isFileType(type)) return []
    if (isListType(type) && isRecordType(type.list)) return []
    const fromTarget = planned !== undefined && planned.source === "target"
    const required = spec.required !== false
    const base: Base = {
      name: spec.name,
      // The label line without the input's key: its label says it.
      code: "",
      label: spec.label,
      group: text(fromTarget ? "group.fromTarget" : "group.toFill"),
      missing:
        required &&
        planned?.state !== "reading" &&
        (planned?.state === "missing" || isEmptyValue(planned?.value)),
      ...(spec.help === undefined ? {} : { help: spec.help }),
      required,
      state:
        planned?.state === "reading"
          ? "reading"
          : planned?.note !== null && planned?.note !== undefined
            ? "failed"
            : "idle",
      ...(planned === undefined || planned.source === "typed" || planned.source === "none"
        ? {}
        : { source: sourceOf(launchable, targets, spec.name, planned.source, fieldLabel) }),
      trust: planned?.trust ?? "own",
    }
    if (!isListType(type)) return [scalarField(base, type, spec)]
    const item = type.list
    return isRecordType(item)
      ? []
      : [listField(base, item, spec, pickedOf(launchable, plan, targets, reads, spec.name))]
  })
