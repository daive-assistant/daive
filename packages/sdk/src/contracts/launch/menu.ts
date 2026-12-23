import {
  type ActionKindInfo,
  type Binding,
  type ButtonDisplay,
  isInMenus,
  type Launchable,
  type Subject,
} from "../actions/Action.ts"
import type { TargetSnapshot } from "../targets/Target.ts"
import { literal, type Text } from "../values/Text.ts"
import { type Need, NO_CHOICES, type PlanInput } from "./Launch.ts"
import { bindingFor, plan } from "./plan.ts"

/**
 * The name of `launchable` on `target`: its binding's ("Start"), or its resume name once the work
 * has begun (`Binding.resume`), else its own.
 */
export const labelOn = (launchable: Launchable, target: TargetSnapshot | undefined): Text => {
  if (target === undefined) return launchable.label
  const binding = bindingFor(launchable, target.ref.kind)
  if (binding === undefined) return launchable.label
  if (resumable(launchable, target) && binding.resume !== undefined) return binding.resume.label
  return binding.label ?? launchable.label
}

/**
 * Whether the work `launchable` begins on `target` has begun (`Binding.resume`): it is then the
 * next step at any of the target's stages, under its resume name ("Resume").
 */
export const resumable = (launchable: Launchable, target: TargetSnapshot): boolean => {
  const resume = bindingFor(launchable, target.ref.kind)?.resume
  return resume !== undefined && target.values[resume.field] === true
}

/** The next-step button of a launchable on a target: its label, its icon, its color, what it shows. */
export interface NextStepLook {
  readonly label: Text
  /** A lucide icon's name (`git-branch`); ▶ without it. */
  readonly icon: string | null
  /** A button color of the theme (`sky`); violet, the primary button's, without it. */
  readonly color: string | null
  /** Its label and icon, or one alone (`ButtonLook.display`). */
  readonly display: ButtonDisplay
}

/**
 * How the next-step button shows `launchable` on `target`: its own label (`Launchable.button`),
 * else its name there (`labelOn`), its own icon and color, and what it shows. Once the work has
 * begun, its resume name wins: it tells where I stand.
 */
export const buttonOn = (
  launchable: Launchable,
  target: TargetSnapshot | undefined,
): NextStepLook => {
  const begun = target !== undefined && resumable(launchable, target)
  const own = begun ? undefined : launchable.button?.label
  return {
    label: own ?? labelOn(launchable, target),
    icon: launchable.button?.icon ?? null,
    color: launchable.button?.color ?? null,
    display: launchable.button?.display ?? "both",
  }
}

/** One launchable as the actions menu shows it for one target. */
export interface MenuItem {
  readonly subject: Subject
  readonly label: Text
  readonly recommended: boolean
  readonly enabled: boolean
  /** The blocking needs, shown as reasons when disabled. */
  readonly reasons: ReadonlyArray<Need>
}

/** The actions menu of one target. */
export interface ActionMenu {
  readonly recommended: ReadonlyArray<MenuItem>
  /** By action kind, in the order the kinds were registered. */
  readonly groups: ReadonlyArray<{
    readonly kind: string
    readonly label: Text
    readonly items: ReadonlyArray<MenuItem>
  }>
}

/**
 * Blocking at menu level (the item is disabled): `Issues`, `NoWorkspace`, `Checkout`, `TooMany`,
 * and `Target` of a kind other than `workspace`. The others (`Input`, `Reading`, `Workspace`) are
 * settled in the dialog, so the item stays enabled.
 */
export const isBlocking = (need: Need): boolean => {
  switch (need._tag) {
    case "Issues":
    case "NoWorkspace":
    case "Checkout":
    case "TooMany":
      return true
    case "Target":
      return need.kind !== "workspace"
    default:
      return false
  }
}

/**
 * What `actionsFor` reads besides the target: every launchable of the catalog, and what the
 * planner reads. `actionKinds` labels and orders the groups, in the order the kinds were
 * registered; without it, a group is labelled by its kind's id and the groups follow the
 * launchables.
 */
export type MenuContext = Omit<PlanInput, "launchable" | "targets" | "reads" | "choices"> & {
  readonly launchables: ReadonlyArray<Launchable>
  readonly actionKinds?: ReadonlyArray<ActionKindInfo>
}

/** Where a view of `recommendIn` ranks: after every stage. */
const VIEW_RANK = 1000

/** Where a filter of `recommendWhen` ranks: after every view. */
const FILTER_RANK = 2000

/** The first place in `held` of one of `chosen`, `-1` for none. */
const firstOf = (chosen: ReadonlyArray<string>, held: ReadonlyArray<string>): number => {
  const at = chosen.map((one) => held.indexOf(one)).filter((index) => index >= 0)
  return at.length === 0 ? -1 : Math.min(...at)
}

/**
 * How early `binding` recommends its action on `target`: the place in its stages of the first one
 * `recommendAt` names, else after them the place in its views of the first one `recommendIn`
 * names, else after them the place in its filters of the first one `recommendWhen` names;
 * `Infinity` when none meets the target.
 */
export const recommendRank = (
  binding: Binding | undefined,
  target: Pick<TargetSnapshot, "stages" | "views" | "filters">,
): number => {
  const stage = firstOf(binding?.recommendAt ?? [], target.stages)
  if (stage >= 0) return stage
  const view = firstOf(binding?.recommendIn ?? [], target.views ?? [])
  if (view >= 0) return VIEW_RANK + view
  const filter = firstOf(binding?.recommendWhen ?? [], target.filters ?? [])
  return filter >= 0 ? FILTER_RANK + filter : Number.POSITIVE_INFINITY
}

/**
 * For one target: `plan` of each launchable with empty choices and no reads. `NotOffered` items
 * are hidden, and so are those kept out of the menus (`Launchable.inMenus`). An item is recommended when it is enabled and its binding's `recommendAt` meets the
 * target's stages, its `recommendIn` the target's views or its `recommendWhen` the target's filters
 * (`recommendRank`). Recommended items are ordered by the earliest matching stage, then view, then
 * filter, then by catalog order. The menu, the palette, a notice's next step and the next-step
 * button all read this one function.
 */
export const actionsFor = (target: TargetSnapshot, context: MenuContext): ActionMenu => {
  const { launchables, actionKinds, ...planned } = context
  const ranked: Array<{ readonly item: MenuItem; readonly rank: number }> = []
  const byKind = new Map<string, Array<MenuItem>>()
  for (const launchable of launchables) {
    if (!isInMenus(launchable)) continue
    const { needs } = plan({
      ...planned,
      launchable,
      targets: [target],
      reads: {},
      choices: NO_CHOICES,
    })
    if (needs.some((need) => need._tag === "NotOffered")) continue
    const reasons = needs.filter(isBlocking)
    const enabled = reasons.length === 0
    // Begun work comes first while the target is at a stage: what I left is what I take back.
    const rank = !enabled
      ? Number.POSITIVE_INFINITY
      : resumable(launchable, target) && target.stages.length > 0
        ? -1
        : recommendRank(bindingFor(launchable, target.ref.kind), target)
    const item: MenuItem = {
      subject: launchable.subject,
      label: labelOn(launchable, target),
      recommended: Number.isFinite(rank),
      enabled,
      reasons,
    }
    if (item.recommended) ranked.push({ item, rank })
    const group = launchable.subject.kind
    byKind.set(group, [...(byKind.get(group) ?? []), item])
  }
  const order = [...(actionKinds ?? []).map((info) => info.kind), ...byKind.keys()].filter(
    (kind, index, all) => all.indexOf(kind) === index,
  )
  // A group holds several of its kind: "Agents", when the kind says its plural.
  const labelOf = (kind: string): Text => {
    const info = actionKinds?.find((one) => one.kind === kind)
    return info?.plural ?? info?.label ?? literal(kind)
  }
  return {
    // A stable sort: equal stages keep the catalog order.
    recommended: ranked.sort((a, b) => a.rank - b.rank).map(({ item }) => item),
    groups: order.flatMap((kind) => {
      const items = byKind.get(kind)
      return items === undefined ? [] : [{ kind, label: labelOf(kind), items }]
    }),
  }
}

/** The one-click next step: the first recommended item, or `null`. */
export const nextStep = (menu: ActionMenu): MenuItem | null => menu.recommended[0] ?? null
