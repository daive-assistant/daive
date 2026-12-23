import {
  type Binding,
  DEFAULT_ROLE,
  effectiveBindings,
  isOutsideWorkspaces,
  type Launchable,
  needsNoTarget,
  type Placed,
  type PlacementRule,
  roleOf,
  type Source,
  subjectKey,
} from "../actions/Action.ts"
import { type InputSpec, isRequired } from "../actions/Specs.ts"
import { isEnded } from "../runs/Run.ts"
import { WORKSPACE_KIND } from "../targets/coreKinds.ts"
import { fieldValueOf, type TargetKindInfo, type TargetSnapshot } from "../targets/Target.ts"
import { ANY_KIND } from "../values/FieldType.ts"
import { fingerprint } from "../values/fingerprint.ts"
import { issueOf } from "../values/Issue.ts"
import { ValueMessages } from "../values/messages.ts"
import type { Text } from "../values/Text.ts"
import { lowered, type Trust } from "../values/Trust.ts"
import { checkValue, type Value, valueIssues } from "../values/Value.ts"
import {
  type Checkout,
  OUTSIDE_WORKSPACES,
  type PlannedPlacement,
} from "../workspaces/Placement.ts"
import {
  branchFor,
  branchSlugOf,
  type Workspace,
  worktreeFolderOf,
  worktreePathFor,
} from "../workspaces/Workspace.ts"
import { isRestricted, workspacesFor } from "../workspaces/WorkspaceHint.ts"
import {
  type Choices,
  type InputSourceTag,
  type LaunchPlan,
  type Need,
  type PlanInput,
  type PlannedInput,
  type PlanRun,
  type ReadRequest,
  readKeyOf,
} from "./Launch.ts"
import { LaunchMessages } from "./messages.ts"

/** The display order of needs; `Input` and `Reading` keep input order. */
const NEED_RANK: Readonly<Record<Need["_tag"], number>> = {
  Issues: 0,
  NotOffered: 1,
  Target: 2,
  TargetGone: 3,
  Busy: 4,
  TooMany: 5,
  NoWorkspace: 6,
  Workspace: 7,
  Checkout: 8,
  Input: 9,
  Reading: 9,
  Changed: 10,
}

/** `needs` in display order, every `Issues` merged into the first. */
export const orderNeeds = (needs: ReadonlyArray<Need>): ReadonlyArray<Need> => {
  const issues = needs.flatMap((need) => (need._tag === "Issues" ? need.issues : []))
  const others = needs.filter((need) => need._tag !== "Issues")
  const merged: ReadonlyArray<Need> =
    issues.length > 0 ? [{ _tag: "Issues", issues }, ...others] : others
  return merged
    .map((need, index) => ({ need, index }))
    .sort((a, b) => NEED_RANK[a.need._tag] - NEED_RANK[b.need._tag] || a.index - b.index)
    .map(({ need }) => need)
}

/** A value the person left empty: none at all, or only spaces. */
const isBlank = (value: Value): boolean =>
  value === null || (typeof value === "string" && value.trim() === "")

/** The binding a target of `kind` plugs into: its own kind first, then `*`. */
export const bindingFor = (launchable: Placed, kind: string): Binding | undefined => {
  // One that works in no workspace is on none either, not even by a binding of any kind.
  if (kind === WORKSPACE_KIND && isOutsideWorkspaces(launchable)) return undefined
  const bindings = effectiveBindings(launchable)
  return (
    bindings.find((binding) => binding.kind === kind) ?? bindings.find((b) => b.kind === ANY_KIND)
  )
}

/** Whether git takes `name` as a branch (`git check-ref-format --branch`, the usual rules). */
export const isGitBranchName = (name: string): boolean =>
  name.length > 0 &&
  name.length <= 200 &&
  !name.startsWith("-") &&
  !name.startsWith("/") &&
  !name.endsWith("/") &&
  !name.endsWith(".") &&
  !name.endsWith(".lock") &&
  !name.includes("..") &&
  !name.includes("//") &&
  !name.includes("@{") &&
  name !== "@" &&
  // biome-ignore lint/suspicious/noControlCharactersInRegex: git refuses control characters
  !/[\x00-\x20\x7f~^:?*[\\]/.test(name) &&
  name.split("/").every((part) => part !== "" && !part.startsWith("."))

/** The placement rule a launch through `binding` follows. */
export const placementRuleOf = (launchable: Launchable, binding: Binding): PlacementRule =>
  binding.placement ?? launchable.placement

/** How many targets a launch takes: one. */
const TARGETS_AT_MOST = 1

/** The target a launch is on, its kind and the binding it plugs into. */
interface OnTarget {
  readonly first: TargetSnapshot
  readonly kindInfo: TargetKindInfo
  readonly binding: Binding
}

/** What a source gave: a value, a read to wait for, or nothing (with why). */
type Resolved =
  | { readonly _tag: "Value"; readonly value: Value; readonly trust: Trust }
  | { readonly _tag: "Reading"; readonly trust: Trust }
  | { readonly _tag: "None"; readonly trust: Trust; readonly note: Text | null }

/** A source with nothing to read: the input is typed, or keeps its default. */
const NOTHING_GIVEN: Resolved = { _tag: "None", trust: "own", note: null }

const NO_CHOSEN_WORKSPACE = { chosen: null, fromChoice: false } as const

const WORKSPACE_FIELDS = {
  id: (ws: Workspace) => ws.id,
  name: (ws: Workspace) => ws.name,
  path: (ws: Workspace) => ws.path,
  remote: (ws: Workspace) => ws.remote,
  default_branch: (ws: Workspace) => ws.defaultBranch,
} as const

/**
 * Pure, total, deterministic. The dialog runs it on every change; the server runs it again at
 * start, on targets it read again, and refuses when what would run differs from what the dialog
 * showed (`seen`). It never calls a kind, never reads a clock, and never looks at the disk:
 * `TargetSnapshot.workspace` was computed on the server.
 */
export const plan = (input: PlanInput): LaunchPlan => {
  const { launchable, targets, kinds, workspaces, reads, choices } = input
  const needs: Array<Need> = []
  const requested: Array<ReadRequest> = []

  // 1. Issues: the dialog still shows the rest.
  if (launchable.issues.length > 0) needs.push({ _tag: "Issues", issues: launchable.issues })

  /** A stop: the needs so far and the inputs from the choices and defaults only. */
  const stop = (role: string | null): LaunchPlan => ({
    role,
    inputs: launchable.inputs.map((spec) => plainInput(spec, choices)),
    placement: null,
    needs: orderNeeds(needs),
    reads: [],
    readsOutside: false,
    seen: null,
    request: null,
  })

  /** Not in the workspaces it is restricted to. */
  const elsewhere = (kind: string): Need => ({
    _tag: "NotOffered",
    kind,
    only: (launchable.workspaces ?? []).map((one) => one.name),
  })
  const allowed = new Set(workspacesFor(launchable, workspaces).map((one) => one.id))
  /** It works in no workspace: none is chosen, asked for or missing. */
  const outside = isOutsideWorkspaces(launchable)

  // 2. Binding.
  const bindings = effectiveBindings(launchable)
  const [first] = targets
  if (first === undefined && !needsNoTarget(launchable)) {
    const binding = bindings.find((b) => b.kind === "workspace") ?? bindings[0]
    if (binding === undefined) return stop(null)
    const kind = binding.kind === ANY_KIND ? "workspace" : binding.kind
    if (isRestricted(launchable) && allowed.size === 0) {
      needs.push(elsewhere(kind))
      return stop(roleOf(binding))
    }
    needs.push({ _tag: "Target", role: roleOf(binding), kind })
    return stop(roleOf(binding))
  }
  let on: OnTarget | null = null
  if (first !== undefined) {
    const other = targets.find((target) => target.ref.kind !== first.ref.kind)
    if (other !== undefined) {
      needs.push({ _tag: "NotOffered", kind: other.ref.kind })
      return stop(null)
    }
    const kind = first.ref.kind
    const kindInfo = kinds.find((info) => info.kind === kind)
    const binding = bindingFor(launchable, kind)
    if (binding === undefined || kindInfo === undefined) {
      needs.push({ _tag: "NotOffered", kind })
      return stop(null)
    }
    // An action made for some targets of the kind only (`Binding.ids`).
    const only = binding.ids
    if (only !== undefined && targets.some((target) => !only.includes(target.ref.id))) {
      needs.push({ _tag: "NotOffered", kind })
      return stop(null)
    }
    if (placementRuleOf(launchable, binding)._tag === "TargetBranch" && !kindInfo.hasBranch) {
      needs.push({ _tag: "NotOffered", kind })
      return stop(null)
    }

    // Restricted to some workspaces: every target must be able to run in one of them.
    if (
      isRestricted(launchable) &&
      targets.some((target) => {
        const where = workspaceIdsOf(target)
        return where.length > 0 && !where.some((id) => allowed.has(id))
      })
    ) {
      needs.push(elsewhere(kind))
      return stop(roleOf(binding))
    }
    on = { first, kindInfo, binding }
  }
  const role = on === null ? DEFAULT_ROLE : roleOf(on.binding)

  // One run at a time on a target: a live run of this subject holding it.
  if (launchable.exclusive === true) needs.push(...busyNeeds(launchable, targets, input.runs ?? []))

  // 3. How many: the values below are those of the first target.
  if (targets.length > TARGETS_AT_MOST) {
    needs.push({ _tag: "TooMany", role, max: TARGETS_AT_MOST })
  }

  // 4. Workspace.
  const workspace = outside
    ? NO_CHOSEN_WORKSPACE
    : chooseWorkspace(targets, workspaces, choices, needs, (id) =>
        isRestricted(launchable) ? allowed.has(id) : true,
      )
  const ws = workspace.chosen

  // 5. Inputs, in declared order.
  // A target whose text came from outside lowers its `team` fields to `outside`.
  const fieldTrust = ({ first, kindInfo }: OnTarget, field: string | undefined): Trust =>
    field === undefined
      ? "own"
      : lowered(kindInfo.fields.find((f) => f.name === field)?.trust ?? "own", first.outside)

  /** A read's state: asked for once when it is not known. */
  const readState = (request: ReadRequest) => {
    const key = readKeyOf(request)
    const state = reads[key]
    if (state === undefined) {
      if (!requested.some((it) => readKeyOf(it) === key)) requested.push(request)
      return { _tag: "Pending" } as const
    }
    return state
  }

  const fromTarget = (field: string | undefined): Resolved => {
    if (on === null) return NOTHING_GIVEN
    const { first } = on
    const trust = fieldTrust(on, field)
    if (field === undefined) {
      return {
        _tag: "Value",
        value: { kind: first.ref.kind, id: first.ref.id, label: first.label },
        trust,
      }
    }
    const cheap = fieldValueOf(first, field)
    if (cheap !== undefined) return { _tag: "Value", value: cheap, trust }
    const state = readState({ _tag: "Field", target: first.ref, field })
    if (state._tag === "Pending") return { _tag: "Reading", trust }
    if (state._tag === "Failed") return { _tag: "None", trust, note: state.reason }
    return { _tag: "Value", value: state.value, trust }
  }

  const fromWorkspace = (field: keyof typeof WORKSPACE_FIELDS): Resolved =>
    ws !== null
      ? { _tag: "Value", value: WORKSPACE_FIELDS[field](ws), trust: "own" }
      : outside
        ? NOTHING_GIVEN
        : { _tag: "Reading", trust: "own" }

  const resolve = (source: Source): Resolved => {
    switch (source.from) {
      case "target":
        return fromTarget(source.field)
      case "workspace":
        return fromWorkspace(source.field)
      case "value":
        return { _tag: "Value", value: source.value, trust: "own" }
    }
  }

  const tagOf = (source: Source): InputSourceTag => source.from

  const inputs = launchable.inputs.map((spec): PlannedInput => {
    const src = on?.binding.inputs?.[spec.name]
    const typed = Object.hasOwn(choices.inputs, spec.name)
    const isPick = src?.from === "target" && src.pick === true

    // The list a pick chooses from is read even when something is typed: the server checks it.
    const base = isPick ? resolve(src) : null

    const finish = (
      value: Value,
      source: InputSourceTag,
      trust: Trust,
      note: Text | null,
    ): PlannedInput => {
      const none = isBlank(value) || (isPick && Array.isArray(value) && value.length === 0)
      if (none) {
        if (spec.default !== undefined && spec.default !== null) {
          return checked(spec, spec.default, "default", "own", note)
        }
        const required = isRequired(spec)
        if (required) needs.push({ _tag: "Input", name: spec.name, issue: null })
        return {
          name: spec.name,
          value: isPick ? [] : null,
          source,
          state: required ? "missing" : "empty",
          trust,
          note,
        }
      }
      return checked(spec, value, source, trust, note)
    }

    const checked = (
      planned: InputSpec,
      value: Value,
      source: InputSourceTag,
      trust: Trust,
      note: Text | null,
    ): PlannedInput => {
      const issues = valueIssues(planned.type, value)
      for (const issue of issues) needs.push({ _tag: "Input", name: planned.name, issue })
      return {
        name: planned.name,
        value,
        source,
        state: issues.length === 0 ? "ready" : "invalid",
        trust,
        note,
      }
    }

    if (typed) {
      const value = choices.inputs[spec.name] ?? null
      if (isPick && base?._tag === "Value" && Array.isArray(value) && !isBlank(value)) {
        const list = Array.isArray(base.value) ? base.value : []
        const known = (item: Value) => list.some((one) => sameValue(one, item))
        if (!value.every(known)) {
          const issue = issueOf(ValueMessages.text("notInList"))
          needs.push({ _tag: "Input", name: spec.name, issue })
          return {
            name: spec.name,
            value,
            source: "typed",
            state: "invalid",
            trust: "own",
            note: null,
          }
        }
      }
      return finish(value, "typed", "own", null)
    }
    if (src === undefined) return finish(null, "none", "own", null)
    if (isPick) {
      // Nothing picked yet: the list is read for the dialog, the input waits for the person.
      const note = base?._tag === "None" ? base.note : null
      return finish([], "target", base?.trust ?? "own", note)
    }
    const got = resolve(src)
    if (got._tag === "Reading") return reading(spec, got.trust)
    if (got._tag === "None") return finish(null, tagOf(src), got.trust, got.note)
    return finish(got.value, tagOf(src), got.trust, null)
  })

  /** An input that waits for a read, or for the workspace (whose own need explains it). */
  function reading(spec: InputSpec, trust: Trust): PlannedInput {
    if (ws !== null || outside) needs.push({ _tag: "Reading", name: spec.name })
    return { name: spec.name, value: null, source: "none", state: "reading", trust, note: null }
  }

  // 6. Placement, once the workspace is known.
  const rule = on === null ? launchable.placement : placementRuleOf(launchable, on.binding)
  const placement = outside
    ? OUTSIDE_WORKSPACES
    : ws === null
      ? null
      : placementOf(rule, ws, targets, inputs, needs, input.here, input.adopted)

  // 7. Seen.
  const anyReading = inputs.some((it) => it.state === "reading")
  const seen =
    placement === null || anyReading
      ? null
      : seenOf(launchable.digest, placement.workspace, placement.checkout, inputs)

  // 8. Outside text: a value read from a target field of trust `outside`.
  const readsOutside = inputs.some(
    (it) => it.source === "target" && it.trust === "outside" && !isBlank(it.value),
  )

  // 9. Order and result.
  const ordered = orderNeeds(needs)
  const typedInputs = Object.fromEntries(
    launchable.inputs
      .filter((spec) => Object.hasOwn(choices.inputs, spec.name))
      .map((spec) => [spec.name, choices.inputs[spec.name] ?? null]),
  )
  return {
    role,
    inputs,
    placement,
    needs: ordered,
    reads: requested,
    readsOutside,
    seen,
    request:
      ordered.length > 0 || seen === null
        ? null
        : {
            subject: launchable.subject,
            targets: on === null ? {} : { [role]: targets.map((target) => target.ref) },
            inputs: typedInputs,
            workspace: workspace.fromChoice ? choices.workspace : null,
            seen,
          },
  }
}

/**
 * A `Busy` need for each run of `launchable`'s subject, not ended, that holds one of `targets`
 * (the first it holds, as the launch names it). The server gives `plan` the ancestors of a step
 * alone: a target another family holds makes a run wait in the queue (`Claims.target`), never
 * refuses it; a step whose ancestor holds it can never start, and is refused.
 */
export const busyNeeds = (
  launchable: Pick<Launchable, "subject">,
  targets: ReadonlyArray<Pick<TargetSnapshot, "ref" | "label">>,
  runs: ReadonlyArray<PlanRun>,
): ReadonlyArray<Need> => {
  const key = subjectKey(launchable.subject)
  return runs.flatMap((run): ReadonlyArray<Need> => {
    if (isEnded(run.status) || subjectKey(run.subject) !== key) return []
    const held = Object.values(run.targets).flat()
    const target = targets.find((one) =>
      held.some((ref) => ref.kind === one.ref.kind && ref.id === one.ref.id),
    )
    return target === undefined
      ? []
      : [
          {
            _tag: "Busy",
            run: run.id,
            target: { kind: target.ref.kind, id: target.ref.id, label: target.label },
          },
        ]
  })
}

/** Deep equality of two values (a pick's typed items against its list). */
const sameValue = (a: Value, b: Value): boolean => fingerprint(a) === fingerprint(b)

/** An input planned from the choices and defaults only (a stop of the plan). */
const plainInput = (spec: InputSpec, choices: Choices): PlannedInput => {
  if (Object.hasOwn(choices.inputs, spec.name) && !isBlank(choices.inputs[spec.name] ?? null)) {
    const value = choices.inputs[spec.name] ?? null
    const issue = checkValue(spec.type, value)
    return {
      name: spec.name,
      value,
      source: "typed",
      state: issue === null ? "ready" : "invalid",
      trust: "own",
      note: null,
    }
  }
  if (spec.default !== undefined && spec.default !== null) {
    return {
      name: spec.name,
      value: spec.default,
      source: "default",
      state: "ready",
      trust: "own",
      note: null,
    }
  }
  return {
    name: spec.name,
    value: null,
    source: "none",
    state: isRequired(spec) ? "missing" : "empty",
    trust: "own",
    note: null,
  }
}

/** The workspaces `target` could run in, as its kind says. */
const workspaceIdsOf = ({ workspace }: TargetSnapshot): ReadonlyArray<string> =>
  workspace._tag === "Found"
    ? [workspace.workspace]
    : workspace._tag === "Pick"
      ? workspace.options
      : []

/** Step 4: the workspace of the launch, or the needs that say why it is not known. */
const chooseWorkspace = (
  targets: ReadonlyArray<TargetSnapshot>,
  workspaces: ReadonlyArray<Workspace>,
  choices: Choices,
  needs: Array<Need>,
  takes: (id: string) => boolean,
): { readonly chosen: Workspace | null; readonly fromChoice: boolean } => {
  const nowhere = targets.find((target) => target.workspace._tag === "Nowhere")
  if (nowhere !== undefined && nowhere.workspace._tag === "Nowhere") {
    needs.push({ _tag: "NoWorkspace", reason: nowhere.workspace.reason })
    return { chosen: null, fromChoice: false }
  }
  const sets = targets.map((target) => workspaceIdsOf(target).filter(takes))
  const candidates = (sets[0] ?? []).filter((id) => sets.every((set) => set.includes(id)))
  if (candidates.length === 0) {
    needs.push({ _tag: "NoWorkspace", reason: LaunchMessages.text("differentWorkspaces") })
    return { chosen: null, fromChoice: false }
  }
  const picks = targets.flatMap((target) =>
    target.workspace._tag === "Pick" ? [target.workspace.linked] : [],
  )
  const linked = candidates.filter((id) => picks.length > 0 && picks.every((l) => l.includes(id)))
  let id: string | null = null
  let fromChoice = false
  if (choices.workspace !== null && candidates.includes(choices.workspace)) {
    id = choices.workspace
    fromChoice = true
  } else if (candidates.length === 1) id = candidates[0] ?? null
  else if (linked.length === 1) id = linked[0] ?? null
  if (id === null) {
    needs.push({ _tag: "Workspace", options: candidates, linked })
    return { chosen: null, fromChoice: false }
  }
  const found = workspaces.find((ws) => ws.id === id)
  if (found === undefined) {
    needs.push({ _tag: "NoWorkspace", reason: LaunchMessages.text("workspaceUnknown") })
    return { chosen: null, fromChoice: false }
  }
  if (!found.available) {
    needs.push({
      _tag: "NoWorkspace",
      reason: LaunchMessages.text("workspaceUnavailable", { name: found.name }),
    })
    return { chosen: null, fromChoice: false }
  }
  return { chosen: found, fromChoice }
}

/** The path of `checkout` in `ws`. */
const pathOf = (ws: Workspace, checkout: Checkout): string => {
  switch (checkout._tag) {
    case "Main":
      return ws.path
    case "Existing":
      return checkout.path
    case "Isolated":
      return worktreePathFor(ws, checkout.name)
    case "Branch":
      return worktreePathFor(ws, worktreeFolderOf(checkout.branch))
  }
}

/** Step 6: where it runs, or the `Checkout` need that says why it cannot be planned. */
const placementOf = (
  rule: PlacementRule,
  ws: Workspace,
  targets: ReadonlyArray<TargetSnapshot>,
  inputs: ReadonlyArray<PlannedInput>,
  needs: Array<Need>,
  here: PlanInput["here"],
  adopted: PlanInput["adopted"],
): PlannedPlacement | null => {
  const place = (checkout: Checkout): PlannedPlacement => ({
    workspace: ws.id,
    checkout,
    path: pathOf(ws, checkout),
  })
  // A trial that adopts a run works in its folder: nothing is made again.
  if (adopted !== undefined && adopted.workspace === ws.id) return place(adopted.checkout)
  const plannedInput = (name: string) => inputs.find((it) => it.name === name)
  // An isolated copy asked for by a switch: `Here` while it is off.
  const effective: PlacementRule =
    rule._tag === "Isolated" && rule.when !== undefined && plannedInput(rule.when)?.value !== true
      ? { _tag: "Here" }
      : rule
  switch (effective._tag) {
    case "Here": {
      // Launched from a session of this workspace: its own folder, its worktree or the main one.
      if (here !== undefined && here.workspace === ws.id) return place(here.checkout)
      const [only] = targets
      if (
        targets.length === 1 &&
        only !== undefined &&
        only.workspace._tag === "Found" &&
        only.workspace.checkout !== undefined
      ) {
        return place(only.workspace.checkout)
      }
      return place({ _tag: "Main" })
    }
    case "Isolated": {
      if (ws.kind !== "git") {
        needs.push({ _tag: "Checkout", reason: LaunchMessages.text("notGit", { name: ws.name }) })
        return null
      }
      const named = effective.name === undefined ? undefined : plannedInput(effective.name)
      const raw = effective.name === undefined ? (targets[0]?.name ?? null) : (named?.value ?? null)
      const name = typeof raw === "string" ? raw.trim() : ""
      if (name === "") {
        // A required input left empty already says it; an optional one says nothing.
        const alreadySaid =
          named !== undefined && named.state !== "ready" && named.state !== "empty"
        if (!alreadySaid) needs.push({ _tag: "Checkout", reason: LaunchMessages.text("noName") })
        return null
      }
      const baseValue =
        effective.base === undefined ? null : (plannedInput(effective.base)?.value ?? null)
      const base = typeof baseValue === "string" && baseValue.trim() !== "" ? baseValue : null
      // The worktree's folder and its branch, both from the name as git takes it.
      const slug = branchSlugOf(name)
      if (slug === "") {
        // Said at the field it comes from, when an input names it.
        const reason = LaunchMessages.text("noBranchName")
        needs.push(
          effective.name === undefined
            ? { _tag: "Checkout", reason }
            : { _tag: "Input", name: effective.name, issue: issueOf(reason) },
        )
        return null
      }
      // The branch the target names, or an input: as given, when git can take it.
      const branchRaw =
        effective.branch === undefined
          ? null
          : effective.branch === "target"
            ? (targets[0]?.branch ?? null)
            : (plannedInput(effective.branch)?.value ?? null)
      const given = typeof branchRaw === "string" ? branchRaw.trim() : ""
      if (given !== "" && !isGitBranchName(given)) {
        const reason = LaunchMessages.text("badBranchName", { branch: given })
        needs.push(
          effective.branch === undefined || effective.branch === "target"
            ? { _tag: "Checkout", reason }
            : { _tag: "Input", name: effective.branch, issue: issueOf(reason) },
        )
        return null
      }
      return place({
        _tag: "Isolated",
        name: slug,
        branch: given !== "" ? given : branchFor(ws.worktrees, name),
        base,
      })
    }
    case "TargetBranch": {
      if (ws.kind !== "git") {
        needs.push({ _tag: "Checkout", reason: LaunchMessages.text("notGit", { name: ws.name }) })
        return null
      }
      const [target] = targets
      const branch = target?.branch ?? null
      if (branch === null) {
        needs.push({
          _tag: "Checkout",
          reason: LaunchMessages.text("noBranch", { target: target?.label ?? "" }),
        })
        return null
      }
      const ref = target?.branchRef
      return place({ _tag: "Branch", branch, ...(ref === undefined ? {} : { ref }) })
    }
    // Planned before any workspace: never here.
    case "NoWorkspace":
      return OUTSIDE_WORKSPACES
  }
}

/**
 * Step 7: the fingerprint of what will run: the digest, the placement and every value that did
 * not come from the person, sorted by name.
 */
const seenOf = (
  digest: string,
  workspace: string | null,
  checkout: Checkout | null,
  inputs: ReadonlyArray<PlannedInput>,
): string =>
  fingerprint({
    digest,
    workspace,
    checkout,
    inputs: inputs
      .filter((it) => it.source !== "typed")
      .map((it): [string, Value] => [it.name, it.value])
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  })
