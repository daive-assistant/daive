import {
  type Binding,
  effectiveBindings,
  type LabelledRef,
  type Launchable,
  type PlacementRule,
  type Subject,
  subjectKey,
} from "@daive/sdk/contracts"

/** One of my actions a session could be offered as a subagent: on which target, by which binding. */
export interface SubagentChoice {
  readonly launchable: Launchable
  readonly binding: Binding
  readonly target: LabelledRef
}

/** Whether `binding` takes `target`: its kind (or any, `*`), and its id when it names some. */
const takes = (binding: Binding, target: LabelledRef): boolean =>
  (binding.kind === target.kind || binding.kind === "*") &&
  (binding.ids === undefined || binding.ids.includes(target.id))

/**
 * The binding of `launchable` that takes `target`: one of its kind before a `*` one, as a kind's own
 * binding wins over any. `null`: none takes it.
 */
const bindingFor = (launchable: Launchable, target: LabelledRef): Binding | null => {
  const bindings = effectiveBindings(launchable.bindings)
  return (
    bindings.find((one) => one.kind === target.kind && takes(one, target)) ??
    bindings.find((one) => takes(one, target)) ??
    null
  )
}

/**
 * The actions a session working on `targets` (in their order: its run's, else its worktree and its
 * workspace) could be offered as subagents, in the catalog's order: those of a kind that works as a
 * subagent (`hasSide`), without issues, but its own action `own`, each on the first of `targets`
 * one of its bindings takes. Pure.
 */
export const subagentChoicesOf = (
  launchables: ReadonlyArray<Launchable>,
  hasSide: (kind: string) => boolean,
  targets: ReadonlyArray<LabelledRef>,
  own: Subject | null,
): ReadonlyArray<SubagentChoice> =>
  launchables.flatMap((launchable): ReadonlyArray<SubagentChoice> => {
    if (!hasSide(launchable.subject.kind) || launchable.issues.length > 0) return []
    if (own !== null && subjectKey(own) === subjectKey(launchable.subject)) return []
    for (const target of targets) {
      const binding = bindingFor(launchable, target)
      if (binding !== null) return [{ launchable, binding, target }]
    }
    return []
  })

/**
 * Where an action placed by `placement` would work as a run: on its target's branch (`target`),
 * and in a worktree of its own (`apart`). An `Isolated` placement with a `when` switch is apart
 * only when switched on, which a subagent never is.
 */
export const placementWants = (
  placement: PlacementRule,
): { readonly target: boolean; readonly apart: boolean } => {
  switch (placement._tag) {
    case "Here":
      return { target: false, apart: false }
    case "TargetBranch":
      return { target: true, apart: true }
    case "Isolated":
      return {
        target: placement.branch === "target",
        apart: placement.when === undefined,
      }
  }
}
