import {
  bindingFor,
  type FieldType,
  type InputSourceTag,
  isLabelledRef,
  isListType,
  type Launchable,
  type LaunchPlan,
  literal,
  type ReadState,
  readKeyOf,
  roleOf,
  type TargetSnapshot,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import type { FieldDescriptor } from "@daive/sdk/ui"
import { inputFieldsOf } from "@daive/sdk/web"
import { CatalogWebMessages } from "../messages.ts"

const text = CatalogWebMessages.text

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
 * marked. Each input's control is `inputFieldsOf`'s (the SDK's, which a plugin's forms share): a
 * record or a file has no form here, a run's step or an operation gives it; what this adds is
 * the launch's own: the plan, its reads and its targets.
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
    // The target the action runs on: the dialog says it once, under its title, not as a field.
    if (planned?.source === "target" && isTargetType(spec.type)) return []
    const [field] = inputFieldsOf([spec])
    if (field === undefined) return []
    const fromTarget = planned !== undefined && planned.source === "target"
    const placed = {
      // The label line without the input's key: its label says it.
      code: "",
      group: text(fromTarget ? "group.fromTarget" : "group.toFill"),
      missing:
        field.required &&
        planned?.state !== "reading" &&
        (planned?.state === "missing" || isEmptyValue(planned?.value)),
      state:
        planned?.state === "reading"
          ? ("reading" as const)
          : planned?.note !== null && planned?.note !== undefined
            ? ("failed" as const)
            : ("idle" as const),
      ...(planned === undefined || planned.source === "typed" || planned.source === "none"
        ? {}
        : { source: sourceOf(launchable, targets, spec.name, planned.source, fieldLabel) }),
      trust: planned?.trust ?? "own",
    }
    // A list picked from a field read: its options are what the read gave, once done.
    const picked = isListType(spec.type)
      ? pickedOf(launchable, plan, targets, reads, spec.name)
      : null
    if (picked === null) return [{ ...field, ...placed }]
    return [
      {
        name: field.name,
        label: field.label,
        ...(field.help === undefined ? {} : { help: field.help }),
        required: field.required,
        ...placed,
        kind: "pick",
        options: pickOptions(picked),
        many: true,
      },
    ]
  })
