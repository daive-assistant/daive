import { checksIssues } from "../checks/Check.ts"
import { WORKSPACE_KIND } from "../targets/coreKinds.ts"
import { BUILTIN_FIELDS, builtinFields, type TargetKindInfo } from "../targets/Target.ts"
import {
  ANY_KIND,
  assignable,
  type FieldType,
  isListType,
  isTextType,
} from "../values/FieldType.ts"
import { type Issue, issueOf } from "../values/Issue.ts"
import { checkValue } from "../values/Value.ts"
import { VariablesMessages } from "../variables/messages.ts"
import { isRestricted } from "../workspaces/WorkspaceHint.ts"
import {
  type Binding,
  isOutsideWorkspaces,
  type Launchable,
  type PlacementRule,
  type Source,
} from "./Action.ts"
import { BindingIssueMessages, DefIssueMessages, PlacementIssueMessages } from "./messages.ts"
import { outputIssues } from "./Output.ts"
import type { InputSpec } from "./Specs.ts"

/** What `launchableIssues` checks a launchable against. */
export interface IssuesContext {
  /** The registered kinds of target: a kind no plugin of the project brings counts as unknown. */
  readonly kinds: ReadonlyArray<TargetKindInfo>
  /** The names of the variables of the project; absent: those it names are not checked. */
  readonly variables?: ReadonlyArray<string>
  /** Whether its kind's runs can work in no workspace; absent: not checked. */
  readonly withoutWorkspace?: boolean
}

/** An input name: lower case first, then lower case, digits or `_`; never `daive_*` (the core's). */
const INPUT_NAME = /^[a-z][a-z0-9_]{0,39}$/
const isInputName = (name: string) => INPUT_NAME.test(name) && !name.startsWith("daive_")

/** The fields of a workspace a source may read, all text. */
const WORKSPACE_FIELD_TYPE: FieldType = "string"

/**
 * The core's save-time checks of a launchable: names, defaults, the form of its output, bindings,
 * placement and sources, each `Issue` with its `at`. Pure; runs where definitions are listed (the
 * catalog) and where they are saved (editors, the server). The core codes are Text keys under
 * `core.def`, `core.output`, `core.binding`, `core.placement` and `core.template` (the last one
 * checked by the kind, with `renderTemplate`); its checks' under `core.checks` (`checksIssues`).
 */
export const launchableIssues = (
  launchable: Launchable,
  context: IssuesContext,
): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  const add = (text: Parameters<typeof issueOf>[0], at: string) => issues.push(issueOf(text, at))
  const inputOf = (name: string) => launchable.inputs.find((spec) => spec.name === name)

  // Names and defaults.
  launchable.inputs.forEach((spec, i) => {
    if (!isInputName(spec.name)) add(DefIssueMessages.text("inputNameInvalid"), `inputs.${i}.name`)
    else if (launchable.inputs.findIndex((other) => other.name === spec.name) !== i) {
      add(DefIssueMessages.text("inputDuplicate"), `inputs.${i}.name`)
    }
    if (spec.default !== undefined && checkValue(spec.type, spec.default) !== null) {
      add(DefIssueMessages.text("defaultInvalid"), `inputs.${i}.default`)
    }
  })
  launchable.outputs.forEach((spec, i) => {
    if (launchable.outputs.findIndex((other) => other.name === spec.name) !== i) {
      add(DefIssueMessages.text("outputDuplicate"), `outputs.${i}.name`)
    }
  })

  // The form of its output.
  issues.push(...outputIssues(launchable.output, launchable.outputs))

  // Its checks.
  if (launchable.checks !== undefined) issues.push(...checksIssues(launchable.checks))

  // The variables it reads.
  for (const name of launchable.variables ?? []) {
    if (context.variables !== undefined && !context.variables.includes(name)) {
      add(VariablesMessages.text("issue.unknown", { name }), "variables")
    }
  }

  // Placement of the launchable.
  placementIssues(launchable.placement, launchable.inputs, "placement", add)
  if (isOutsideWorkspaces(launchable)) outsideIssues(launchable, context, add)

  // Bindings.
  launchable.bindings.forEach((binding, i) => {
    const at = `bindings.${i}`
    const kind =
      binding.kind === ANY_KIND ? null : context.kinds.find((k) => k.kind === binding.kind)
    if (kind === undefined) {
      add(BindingIssueMessages.text("kindUnknown", { kind: binding.kind }), `${at}.kind`)
    }
    if (launchable.bindings.findIndex((other) => other.kind === binding.kind) !== i) {
      add(BindingIssueMessages.text("kindDuplicate", { kind: binding.kind }), `${at}.kind`)
    }
    for (const [name, source] of Object.entries(binding.inputs ?? {})) {
      const spec = inputOf(name)
      const sourceAt = `${at}.inputs.${name}`
      if (spec === undefined) {
        add(BindingIssueMessages.text("inputUnknown", { input: name }), sourceAt)
        continue
      }
      sourceIssues(source, spec, binding, kind, sourceAt, add)
    }
    if (kind !== null && kind !== undefined) {
      binding.recommendAt?.forEach((stage, s) => {
        if (!kind.stages.some((known) => known.id === stage)) {
          add(BindingIssueMessages.text("stageUnknown", { stage }), `${at}.recommendAt.${s}`)
        }
      })
    }
    if (binding.placement !== undefined) {
      placementIssues(binding.placement, launchable.inputs, `${at}.placement`, add)
      if (isOutsideWorkspaces(binding) || isOutsideWorkspaces(launchable)) {
        add(PlacementIssueMessages.text("noWorkspaceBinding"), `${at}.placement`)
      }
    }
  })
  return issues
}

/** What contradicts an action that works in no workspace: refused, never left out in silence. */
const outsideIssues = (
  launchable: Launchable,
  context: IssuesContext,
  add: (text: Parameters<typeof issueOf>[0], at: string) => void,
) => {
  if (context.withoutWorkspace === false) {
    add(PlacementIssueMessages.text("noWorkspaceKind"), "placement")
  }
  if (isRestricted(launchable)) {
    add(PlacementIssueMessages.text("noWorkspaceRestricted"), "workspaces")
  }
  if (launchable.checks !== undefined) {
    add(PlacementIssueMessages.text("noWorkspaceChecks"), "checks")
  }
  launchable.bindings.forEach((binding, i) => {
    if (binding.kind === WORKSPACE_KIND) {
      add(PlacementIssueMessages.text("noWorkspaceTarget"), `bindings.${i}.kind`)
    }
    for (const [name, source] of Object.entries(binding.inputs ?? {})) {
      if (source.from !== "workspace") continue
      add(
        PlacementIssueMessages.text("noWorkspaceSource", { input: name }),
        `bindings.${i}.inputs.${name}`,
      )
    }
  })
}

/** `Isolated.name` and `.base` name inputs of a text type, `Isolated.when` a boolean one. */
const placementIssues = (
  rule: PlacementRule,
  inputs: ReadonlyArray<InputSpec>,
  at: string,
  add: (text: Parameters<typeof issueOf>[0], at: string) => void,
) => {
  if (rule._tag !== "Isolated") return
  for (const key of ["name", "base"] as const) {
    const name = rule[key]
    if (name === undefined) continue
    const spec = inputs.find((one) => one.name === name)
    if (spec === undefined || !isTextType(spec.type)) {
      add(PlacementIssueMessages.text("inputUnknown", { input: name }), `${at}.${key}`)
    }
  }
  if (rule.when === undefined) return
  const when = inputs.find((one) => one.name === rule.when)
  if (when === undefined || when.type !== "boolean") {
    add(PlacementIssueMessages.text("whenUnknown", { input: rule.when }), `${at}.when`)
  }
}

/** One source of a binding, against the input it fills. */
const sourceIssues = (
  source: Source,
  spec: InputSpec,
  binding: Binding,
  kind: TargetKindInfo | null | undefined,
  at: string,
  add: (text: Parameters<typeof issueOf>[0], at: string) => void,
) => {
  const mismatch = (field: string) =>
    add(BindingIssueMessages.text("typeMismatch", { input: spec.name, field }), at)
  switch (source.from) {
    case "target": {
      if (source.field === undefined) {
        const type: FieldType = { target: kind === null ? ANY_KIND : binding.kind }
        if (!assignable(type, spec.type)) mismatch(binding.kind)
        return
      }
      const field = source.field
      if (kind === null && !(BUILTIN_FIELDS as ReadonlyArray<string>).includes(field)) {
        add(BindingIssueMessages.text("wildcardField", { field }), `${at}.field`)
        return
      }
      if (kind === undefined) return
      const fields = kind === null ? builtinFields("outside") : kind.fields
      const info = fields.find((f) => f.name === field)
      if (info === undefined) {
        add(BindingIssueMessages.text("fieldUnknown", { kind: binding.kind, field }), `${at}.field`)
        return
      }
      if (source.pick === true) {
        if (!isListType(info.type)) {
          add(BindingIssueMessages.text("pickNeedsList", { input: spec.name }), `${at}.pick`)
        } else if (!assignable(info.type, spec.type)) mismatch(field)
        return
      }
      if (!assignable(info.type, spec.type)) mismatch(field)
      return
    }
    case "workspace":
      if (!assignable(WORKSPACE_FIELD_TYPE, spec.type)) mismatch(source.field)
      return
    case "value":
      if (checkValue(spec.type, source.value) !== null) mismatch(spec.name)
      return
  }
}
