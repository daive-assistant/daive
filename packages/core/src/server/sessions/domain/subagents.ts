import {
  type Binding,
  effectiveBindings,
  type LabelledRef,
  type Launchable,
  type PlacementRule,
  type Subject,
  subjectKey,
} from "@daive/sdk/contracts"
import { SUBAGENT_TEXTS } from "./ModelTexts.ts"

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
  const bindings = effectiveBindings(launchable)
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
 * and in a folder of its own, a worktree or none of a workspace's (`apart`). An `Isolated` placement with a `when` switch is apart
 * only when switched on, which a subagent never is.
 */
export const placementWants = (
  placement: PlacementRule,
): { readonly target: boolean; readonly apart: boolean } => {
  switch (placement._tag) {
    case "Here":
      return { target: false, apart: false }
    case "NoWorkspace":
      return { target: false, apart: true }
    case "TargetBranch":
      return { target: true, apart: true }
    case "Isolated":
      return {
        target: placement.branch === "target",
        apart: placement.when === undefined,
      }
  }
}

/** The key of Daive a call of `Agent` names: its `subagent_type`, `null` when it names none. */
export const calledKeyOf = (input: Readonly<Record<string, unknown>>): string | null => {
  const type = input.subagent_type
  return typeof type === "string" && type !== "" ? type : null
}

/** What the gate knows of a session's subagents when a call of `Agent` comes. */
export interface GateState {
  /** The keys its process was opened with: Claude Code knows Daive's definitions under them. */
  readonly opened: ReadonlySet<string>
  /** Those Claude Code holds another definition under: its own, never judged by Daive. */
  readonly shadowed: ReadonlySet<string>
  /** The keys the session is offered now. */
  readonly offered: ReadonlySet<string>
  /** The keys a pass lets start without a card (I named it, an event let it, my yes to a parked card). */
  readonly passes: ReadonlySet<string>
}

/** What the gate does with a call: Claude Code's to decide, refused, let through on a pass, or a card. */
export type GateVerdict =
  | { readonly _tag: "NotOurs" }
  | { readonly _tag: "Deny"; readonly reason: string }
  | { readonly _tag: "Pass"; readonly key: string }
  | { readonly _tag: "Ask"; readonly key: string }

/**
 * The gate's verdict on a call of `Agent` (`fromSubagent`: a subagent made it), in order: a call
 * that names no key Daive gave this process, or one Claude Code shadows, is not Daive's; a
 * subagent never starts one of Daive's; a key no longer offered is gone; a pass lets it through;
 * otherwise the person is asked. Pure: the caller consumes the pass.
 */
export const gateOf = (
  call: { readonly fromSubagent: boolean; readonly input: Readonly<Record<string, unknown>> },
  state: GateState,
): GateVerdict => {
  const key = calledKeyOf(call.input)
  if (key === null || !state.opened.has(key) || state.shadowed.has(key)) return { _tag: "NotOurs" }
  if (call.fromSubagent) return { _tag: "Deny", reason: SUBAGENT_TEXTS.nested }
  if (!state.offered.has(key)) return { _tag: "Deny", reason: SUBAGENT_TEXTS.gone(key) }
  if (state.passes.has(key)) return { _tag: "Pass", key }
  return { _tag: "Ask", key }
}

/** What a call of a subagent of Daive never keeps: it would give it more than its session has. */
export const STRIPPED_CALL_FIELDS: ReadonlyArray<string> = [
  "isolation",
  "model",
  "effort",
  "mode",
  "name",
]

/**
 * The input a call of `key` goes on with: its `description` and `subagent_type` as Claude wrote
 * them, its task rendered by Daive (where it works, its instructions `brief`, then `asked`), in
 * the foreground while the run of the session lives (`foreground`), and never a field that would
 * give it its own worktree, model, effort, mode or name.
 */
export const callInputOf = (
  key: string,
  where: { readonly folder: string; readonly branch: string | null },
  brief: string,
  asked: string,
  input: Readonly<Record<string, unknown>>,
  foreground: boolean,
): Readonly<Record<string, unknown>> => ({
  ...Object.fromEntries(
    Object.entries(input).filter(([field]) => !STRIPPED_CALL_FIELDS.includes(field)),
  ),
  prompt: SUBAGENT_TEXTS.task(key, where.folder, where.branch, brief, asked),
  ...(foreground ? { run_in_background: false } : {}),
})

/**
 * The keys of `offered` Claude Code does not run Daive's definition under: it does not list them,
 * or the description it gives does not end with Daive's mark (an agent of the same name, the
 * person's, the project's or a plugin's, wins).
 */
export const shadowedOf = (
  offered: ReadonlyArray<{ readonly key: string }>,
  agents: ReadonlyArray<{ readonly name: string; readonly description: string }>,
): ReadonlySet<string> =>
  new Set(
    offered
      .filter(({ key }) => {
        const known = agents.find((agent) => agent.name === key)
        return known === undefined || !known.description.endsWith(SUBAGENT_TEXTS.mark)
      })
      .map(({ key }) => key),
  )

/**
 * What a process must be opened again for: the keys, the descriptions, the models, the efforts and
 * the turns of what it is offered, and the keys shadowed. Never the instructions: they go with
 * each call.
 */
export const offeredDigest = (
  offered: ReadonlyArray<{
    readonly key: string
    readonly look: {
      readonly description: string
      readonly model?: string | undefined
      readonly effort?: string | undefined
      readonly maxTurns?: number | undefined
    }
  }>,
  shadowed: ReadonlySet<string>,
): string =>
  JSON.stringify({
    offered: offered
      .map(({ key, look }) => [
        key,
        look.description,
        look.model ?? null,
        look.effort ?? null,
        look.maxTurns ?? null,
      ])
      .toSorted((a, b) => String(a[0]).localeCompare(String(b[0]))),
    shadowed: [...shadowed].toSorted(),
  })
