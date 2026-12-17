import { WORKSPACE_FIELDS, WORKSPACE_KIND, WORKTREE_KIND } from "../targets/coreKinds.ts"
import { builtinFields, type FieldInfo, type TargetKindInfo } from "../targets/Target.ts"
import { assignable } from "../values/FieldType.ts"
import type { Binding, Source } from "./Action.ts"
import type { InputSpec } from "./Specs.ts"

/**
 * Where a launchable's inputs come from on each kind of target it plugs onto (`bindings`): what
 * an editor of actions edits with `BindingsEditor`. Pure: each function takes the bindings and
 * gives the next ones.
 */

const WORKSPACE_ORDER = ["id", "name", "path", "remote", "default_branch"]

/** The fields of the workspace a run is placed in (`FromWorkspace`), with their labels. */
export const WORKSPACE_SOURCE_FIELDS: ReadonlyArray<FieldInfo> = [
  ...builtinFields("own").filter((one) => one.name === "name"),
  ...WORKSPACE_FIELDS.filter((one) => WORKSPACE_ORDER.includes(one.name)),
].toSorted((a, b) => WORKSPACE_ORDER.indexOf(a.name) - WORKSPACE_ORDER.indexOf(b.name))

type WorkspaceField = "id" | "name" | "path" | "remote" | "default_branch"

/** Whether a target of `kind` itself fills `input` (`{ target: kind }` or any kind). */
export const targetFills = (kind: string, input: InputSpec): boolean =>
  typeof input.type === "object" &&
  "target" in input.type &&
  (input.type.target === "*" || input.type.target === kind)

/** The fields of `kind` whose value may fill `input`. */
export const sourceFieldsFor = (kind: TargetKindInfo, input: InputSpec): ReadonlyArray<FieldInfo> =>
  kind.fields.filter((field) => assignable(field.type, input.type))

/** The fields of the workspace whose value may fill `input`. */
export const workspaceSourceFieldsFor = (input: InputSpec): ReadonlyArray<FieldInfo> =>
  WORKSPACE_SOURCE_FIELDS.filter((field) => assignable(field.type, input.type))

/** Names that point at another field than their own. */
const ALIASES: Readonly<Record<string, ReadonlyArray<string>>> = {
  branch: ["source_branch", "branch"],
  source_branch: ["source_branch", "branch"],
  target: ["target_branch"],
  target_branch: ["target_branch"],
  onto: ["target_branch"],
  jobs: ["failed_jobs"],
  failed_jobs: ["failed_jobs"],
  threads: ["unresolved_threads"],
  link: ["url"],
}

/**
 * Where the value of `input` most likely comes from on a target of `kind`: the target itself for
 * a `{ target }` input, a field of the same name (or a known alias), then the branch or the URL
 * by type, then a field of the workspace of the same name. `undefined`: typed at launch.
 */
export const guessSource = (kind: TargetKindInfo, input: InputSpec): Source | undefined => {
  if (targetFills(kind.kind, input)) return { from: "target" }
  const fields = sourceFieldsFor(kind, input)
  const named = [input.name, ...(ALIASES[input.name] ?? [])]
  for (const name of named) {
    const field = fields.find((one) => one.name === name)
    if (field !== undefined) return { from: "target", field: field.name }
  }
  if (input.type === "branch" && kind.hasBranch) {
    const field = fields.find((one) => one.name === "branch")
    if (field !== undefined) return { from: "target", field: "branch" }
  }
  if (input.type === "url" && fields.some((one) => one.name === "url"))
    return { from: "target", field: "url" }
  const workspace = workspaceSourceFieldsFor(input).find((one) => one.name === input.name)
  if (workspace !== undefined) return { from: "workspace", field: workspace.name as WorkspaceField }
  return undefined
}

/** The binding of `kind`, if there is one. */
export const bindingOfKind = (
  bindings: ReadonlyArray<Binding>,
  kind: string,
): Binding | undefined => bindings.find((one) => one.kind === kind)

/**
 * Plugs onto `kind`, or unplugs from it. A new binding guesses, for each input, which field of the
 * target fills it: switching a kind on fills the mapping.
 */
export const bindingsWithKind = (
  bindings: ReadonlyArray<Binding>,
  inputs: ReadonlyArray<InputSpec>,
  kind: TargetKindInfo,
  on: boolean,
): ReadonlyArray<Binding> => {
  const present = bindingOfKind(bindings, kind.kind) !== undefined
  if (on === present) return bindings
  if (!on) return bindings.filter((one) => one.kind !== kind.kind)
  const filled = Object.fromEntries(
    inputs.flatMap((input) => {
      const source = guessSource(kind, input)
      return source === undefined ? [] : [[input.name, source] as const]
    }),
  )
  const binding: Binding =
    Object.keys(filled).length === 0 ? { kind: kind.kind } : { kind: kind.kind, inputs: filled }
  return [...bindings, binding]
}

/** Without the binding of `kind` (one no plugin of the project brings). */
export const bindingsWithoutKind = (
  bindings: ReadonlyArray<Binding>,
  kind: string,
): ReadonlyArray<Binding> => bindings.filter((one) => one.kind !== kind)

/** Where `input` takes its value on `kind`: `source`, or typed at launch with `null`. */
export const bindingsWithSource = (
  bindings: ReadonlyArray<Binding>,
  kind: string,
  input: string,
  source: Source | null,
): ReadonlyArray<Binding> =>
  bindings.map((binding): Binding => {
    if (binding.kind !== kind) return binding
    const { [input]: _, ...others } = binding.inputs ?? {}
    const next = source === null ? others : { ...others, [input]: source }
    const { inputs: __, ...rest } = binding
    return Object.keys(next).length === 0 ? rest : { ...rest, inputs: next }
  })

/** Without what fills the input `name`, on every kind (the input is gone). */
export const bindingsWithoutInput = (
  bindings: ReadonlyArray<Binding>,
  name: string,
): ReadonlyArray<Binding> =>
  bindings.map((binding): Binding => {
    if (binding.inputs?.[name] === undefined) return binding
    const { [name]: _, ...others } = binding.inputs
    const { inputs: __, ...rest } = binding
    return Object.keys(others).length === 0 ? rest : { ...rest, inputs: others }
  })

/** What filled the input `from` now fills `to`, on every kind (the input was renamed). */
export const bindingsWithInputRenamed = (
  bindings: ReadonlyArray<Binding>,
  from: string,
  to: string,
): ReadonlyArray<Binding> =>
  from === to
    ? bindings
    : bindings.map((binding): Binding => {
        const source = binding.inputs?.[from]
        if (source === undefined || binding.inputs === undefined) return binding
        const { [from]: _, ...others } = binding.inputs
        return { ...binding, inputs: { ...others, [to]: source } }
      })

/** Turns the stage `stage` of `kind` on or off, in the kind's order (`order`, its stages' ids). */
export const bindingsWithStage = (
  bindings: ReadonlyArray<Binding>,
  kind: string,
  stage: string,
  order: ReadonlyArray<string> = [],
): ReadonlyArray<Binding> =>
  bindings.map((binding): Binding => {
    if (binding.kind !== kind) return binding
    const now = binding.recommendAt ?? []
    const chosen = now.includes(stage) ? now.filter((one) => one !== stage) : [...now, stage]
    const next = [
      ...order.filter((one) => chosen.includes(one)),
      ...chosen.filter((one) => !order.includes(one)),
    ]
    const { recommendAt: _, ...rest } = binding
    return next.length === 0 ? rest : { ...rest, recommendAt: next }
  })

/** Turns `id` on or off in the list `key` of `kind`'s binding, in the kind's order `order`. */
const bindingsWithChosen = (
  key: "recommendIn" | "recommendWhen",
  bindings: ReadonlyArray<Binding>,
  kind: string,
  id: string,
  order: ReadonlyArray<string>,
): ReadonlyArray<Binding> =>
  bindings.map((binding): Binding => {
    if (binding.kind !== kind) return binding
    const now = binding[key] ?? []
    const chosen = now.includes(id) ? now.filter((one) => one !== id) : [...now, id]
    const next = [
      ...order.filter((one) => chosen.includes(one)),
      ...chosen.filter((one) => !order.includes(one)),
    ]
    const { [key]: _, ...rest } = binding
    return next.length === 0 ? rest : { ...rest, [key]: next }
  })

/**
 * Turns the view `view` of `kind` on or off in `recommendIn`, in the kind's order (`order`, its
 * views' ids).
 */
export const bindingsWithView = (
  bindings: ReadonlyArray<Binding>,
  kind: string,
  view: string,
  order: ReadonlyArray<string> = [],
): ReadonlyArray<Binding> => bindingsWithChosen("recommendIn", bindings, kind, view, order)

/**
 * Turns the filter `filter` of `kind` on or off in `recommendWhen`, in the kind's order (`order`,
 * its filters' ids).
 */
export const bindingsWithFilter = (
  bindings: ReadonlyArray<Binding>,
  kind: string,
  filter: string,
  order: ReadonlyArray<string> = [],
): ReadonlyArray<Binding> => bindingsWithChosen("recommendWhen", bindings, kind, filter, order)

/**
 * A source as the value of a `<select>`: `""` typed at launch, `target` the target itself,
 * `target:<field>`, `workspace:<field>`; `other:` for a source the editor does not offer (a
 * fixed value), kept as it is.
 */
export const sourceKey = (source: Source | undefined): string => {
  if (source === undefined) return ""
  switch (source.from) {
    case "target":
      return source.field === undefined ? "target" : `target:${source.field}`
    case "workspace":
      return `workspace:${source.field}`
    default:
      return `other:${source.from}`
  }
}

/** The source a `<select>` value stands for; `previous` keeps its `pick` and its other parts. */
export const sourceOfKey = (key: string, previous?: Source): Source | null => {
  if (key === "") return null
  if (key === "target") return { from: "target" }
  if (key.startsWith("target:")) {
    const field = key.slice("target:".length)
    return previous?.from === "target" && previous.field === field
      ? previous
      : { from: "target", field }
  }
  if (key.startsWith("workspace:"))
    return { from: "workspace", field: key.slice("workspace:".length) as WorkspaceField }
  return previous ?? null
}

/** The inputs a binding fills that are no longer declared. */
export const strayInputs = (binding: Binding, inputs: ReadonlyArray<InputSpec>) =>
  Object.keys(binding.inputs ?? {}).filter((name) => !inputs.some((one) => one.name === name))

/**
 * The kinds a bindings editor offers: the plugins' first, then the workspace; never the worktree
 * unless bound.
 */
export const offeredKinds = (
  kinds: ReadonlyArray<TargetKindInfo>,
  bindings: ReadonlyArray<Binding>,
): ReadonlyArray<TargetKindInfo> => {
  const bound = new Set(bindings.map((one) => one.kind))
  const plugins = kinds.filter((one) => one.plugin !== "core")
  const core = kinds
    .filter((one) => one.plugin === "core")
    .filter((one) => one.kind !== WORKTREE_KIND || bound.has(one.kind))
    .toSorted((a, b) => (a.kind === WORKSPACE_KIND ? -1 : b.kind === WORKSPACE_KIND ? 1 : 0))
  return [...plugins, ...core]
}

/** The stages chosen on a bound kind that its plugin no longer declares. */
export const strayStages = (
  bindings: ReadonlyArray<Binding>,
  kinds: ReadonlyArray<TargetKindInfo>,
): ReadonlyArray<{ readonly kind: string; readonly stage: string }> =>
  bindings.flatMap((binding) => {
    const info = kinds.find((one) => one.kind === binding.kind)
    if (info === undefined) return []
    return (binding.recommendAt ?? [])
      .filter((stage) => !info.stages.some((one) => one.id === stage))
      .map((stage) => ({ kind: binding.kind, stage }))
  })

/**
 * The views chosen on a bound kind that its plugin no longer offers (a custom view removed since).
 * Not an issue: the action still launches, it is just no longer recommended there.
 */
export const strayViews = (
  bindings: ReadonlyArray<Binding>,
  kinds: ReadonlyArray<TargetKindInfo>,
): ReadonlyArray<{ readonly kind: string; readonly view: string }> =>
  bindings.flatMap((binding) => {
    const info = kinds.find((one) => one.kind === binding.kind)
    if (info === undefined) return []
    return (binding.recommendIn ?? [])
      .filter((view) => !info.views.some((one) => one.id === view))
      .map((view) => ({ kind: binding.kind, view }))
  })

/**
 * The filters chosen on a bound kind that the person no longer has (removed since). Not an issue:
 * the action still launches, it is just no longer recommended on what passed them.
 */
export const strayFilters = (
  bindings: ReadonlyArray<Binding>,
  kinds: ReadonlyArray<TargetKindInfo>,
): ReadonlyArray<{ readonly kind: string; readonly filter: string }> =>
  bindings.flatMap((binding) => {
    const info = kinds.find((one) => one.kind === binding.kind)
    if (info === undefined) return []
    return (binding.recommendWhen ?? [])
      .filter((filter) => !(info.filters ?? []).some((one) => one.id === filter))
      .map((filter) => ({ kind: binding.kind, filter }))
  })

/**
 * Whether `binding` recommends its action somewhere: a stage, a view or a filter. What the
 * editors' "Recommendation" counts as filled.
 */
export const recommendsAnywhere = (binding: Binding): boolean =>
  (binding.recommendAt?.length ?? 0) > 0 ||
  (binding.recommendIn?.length ?? 0) > 0 ||
  (binding.recommendWhen?.length ?? 0) > 0

/**
 * Whether the editors offer "Recommendation" for `binding`: its kind has stages, views or
 * filters, or the binding already recommends somewhere.
 */
export const recommendable = (binding: Binding, kinds: ReadonlyArray<TargetKindInfo>): boolean => {
  const info = kinds.find((one) => one.kind === binding.kind)
  return (
    (info?.stages.length ?? 0) > 0 ||
    (info?.views.length ?? 0) > 0 ||
    // A kind that offers filters, even before one is made: the editor says where to make them.
    info?.filters !== undefined ||
    recommendsAnywhere(binding)
  )
}
