import {
  type ActionMenu,
  actionsFor,
  bindingFor,
  buttonOn,
  type LinkedTarget,
  type MenuContext,
  type MenuItem,
  type Need,
  type NextStepLook,
  recommendRank,
  subjectKey,
  type TargetLookup,
  type TargetRef,
  type TargetSnapshot,
  type Text,
  targetKey,
} from "@daive/sdk/contracts"
import { CatalogWebMessages } from "../messages.ts"

/** The menu of the first target read, or why there is none. */
export type MenuState =
  | { readonly _tag: "Ready"; readonly target: TargetSnapshot; readonly menu: ActionMenu }
  | { readonly _tag: "Gone"; readonly reason: Text }

/**
 * The actions of targets, from their snapshots: the menu of the first one found. A target the
 * source no longer has says why.
 */
export const menuOf = (lookups: ReadonlyArray<TargetLookup>, context: MenuContext): MenuState => {
  const found = lookups.find((one) => one._tag === "Found")
  if (found === undefined) {
    const gone = lookups.find((one) => one._tag === "Gone")
    return { _tag: "Gone", reason: gone?.reason ?? CatalogWebMessages.text("readFailed") }
  }
  return { _tag: "Ready", target: found.snapshot, menu: actionsFor(found.snapshot, context) }
}

/** Lower case, without accents: "Résumé" matches "resu". */
const folded = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/**
 * The menu with only the items whose words hold `query` (case and accents ignored); a group left
 * empty goes. `wordsOf` gives an item's label, its kind's label and its description, as shown.
 */
export const filterMenu = (
  menu: ActionMenu,
  query: string,
  wordsOf: (item: MenuItem) => string,
): ActionMenu => {
  const wanted = folded(query.trim())
  if (wanted === "") return menu
  const keep = (item: MenuItem) => folded(wordsOf(item)).includes(wanted)
  return {
    recommended: menu.recommended.filter(keep),
    groups: menu.groups
      .map((group) => ({ ...group, items: group.items.filter(keep) }))
      .filter((group) => group.items.length > 0),
  }
}

/** Why the next step is the next step: its stage, and what else is recommended. */
export interface Recommendation {
  /** The label of the earliest stage of the target the action is recommended at. */
  readonly stage: Text | null
  /** Without a stage: the label of the view of the target it is recommended in. */
  readonly view: Text | null
  /** Without a stage nor a view: the label of the filter it passes that recommends the action. */
  readonly filter: Text | null
  /** The other recommended actions, in the menu's order. */
  readonly others: ReadonlyArray<Text>
}

/** What the next step's tooltip says of `item`, recommended on `target` in `menu`. */
export const recommendationOf = (
  target: TargetSnapshot,
  item: MenuItem,
  menu: ActionMenu,
  context: MenuContext,
): Recommendation => {
  const launchable = context.launchables.find(
    (one) => subjectKey(one.subject) === subjectKey(item.subject),
  )
  const binding = launchable === undefined ? undefined : bindingFor(launchable, target.ref.kind)
  const at = binding?.recommendAt ?? []
  const stage = target.stages.find((one) => at.includes(one))
  const kind = context.kinds.find((one) => one.kind === target.ref.kind)
  const info = kind?.stages.find((one) => one.id === stage)
  // No stage of it: the view it is recommended in ("Backend").
  const inView = (binding?.recommendIn ?? []).find((one) => (target.views ?? []).includes(one))
  const view = kind?.views.find((one) => one.id === inView)
  // Nor a view: the filter it passes that recommends it ("Large changes").
  const withFilter = (binding?.recommendWhen ?? []).find((one) =>
    (target.filters ?? []).includes(one),
  )
  const filter = kind?.filters?.find((one) => one.id === withFilter)
  return {
    stage: info?.label ?? null,
    view: info === undefined ? (view?.label ?? null) : null,
    filter: info === undefined && view === undefined ? (filter?.label ?? null) : null,
    others: menu.recommended
      .filter((one) => subjectKey(one.subject) !== subjectKey(item.subject))
      .map((one) => one.label),
  }
}

/**
 * How the next-step button shows `item` on `target`: the action's own label, icon and color
 * (`buttonOn`), else the item's name, ▶ and violet (a launchable the catalog no longer lists).
 */
export const nextStepLookOf = (
  target: TargetSnapshot,
  item: MenuItem,
  context: MenuContext,
): NextStepLook => {
  const launchable = context.launchables.find(
    (one) => subjectKey(one.subject) === subjectKey(item.subject),
  )
  return launchable === undefined
    ? { label: item.label, icon: null, color: null, display: "both" }
    : buttonOn(launchable, target)
}

/** The snapshots read, in the order asked; `null` when one is gone. */
export const snapshotsOf = (
  lookups: ReadonlyArray<TargetLookup>,
): ReadonlyArray<TargetSnapshot> | null => {
  const snapshots: Array<TargetSnapshot> = []
  for (const lookup of lookups) {
    if (lookup._tag === "Gone") return null
    snapshots.push(lookup.snapshot)
  }
  return snapshots
}

/** The chips of a target's links: one per other end, a certain link winning over a guess. */
export const linkedChips = (
  links: ReadonlyArray<LinkedTarget>,
): ReadonlyArray<{
  readonly ref: TargetRef
  readonly label: string
  readonly href: string | null
  readonly guessed: boolean
}> => {
  const byKey = new Map<
    string,
    {
      readonly ref: TargetRef
      readonly label: string
      readonly href: string | null
      readonly guessed: boolean
    }
  >()
  for (const { link, other } of links) {
    const key = targetKey(other.ref)
    const guessed = link.certainty === "guessed"
    const known = byKey.get(key)
    if (known === undefined || (known.guessed && !guessed)) {
      byKey.set(key, { ref: other.ref, label: other.label, href: other.href, guessed })
    }
  }
  return [...byKey.values()]
}

/** Every item of a menu, the recommended ones and each group's, once each. */
const allItems = (menu: ActionMenu): ReadonlyArray<MenuItem> => {
  const seen = new Set<string>()
  return [...menu.recommended, ...menu.groups.flatMap((group) => group.items)].filter((item) => {
    const key = subjectKey(item.subject)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * What every disabled item of `menu` lacks, when two or more are disabled for the very same needs
 * ("No workspace follows team/web"): said once over the menu rather than under each of them.
 * `null` when fewer are disabled or their needs differ.
 */
export const sharedReasons = (menu: ActionMenu): ReadonlyArray<Need> | null => {
  const disabled = allItems(menu).filter((item) => !item.enabled)
  const [first, ...others] = disabled
  if (first === undefined || others.length === 0) return null
  const key = JSON.stringify(first.reasons)
  return others.every((item) => JSON.stringify(item.reasons) === key) ? first.reasons : null
}

/** Whether a workspace would lift `needs`: the menu offers to add one. */
export const needsWorkspace = (needs: ReadonlyArray<Need>): boolean =>
  needs.some((need) => need._tag === "NoWorkspace")

/**
 * The action that would be the next step at the target's stage, were it not disabled: the row
 * shows it greyed with its reason, rather than nothing. `null` when an enabled one is recommended,
 * or none is recommended at its stages at all.
 */
export const blockedNextStep = (
  target: TargetSnapshot,
  menu: ActionMenu,
  context: MenuContext,
): MenuItem | null => {
  if (menu.recommended.length > 0) return null
  let best: { readonly item: MenuItem; readonly rank: number } | null = null
  for (const item of allItems(menu)) {
    if (item.enabled) continue
    const launchable = context.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(item.subject),
    )
    const rank = recommendRank(
      launchable === undefined ? undefined : bindingFor(launchable, target.ref.kind),
      target,
    )
    if (!Number.isFinite(rank)) continue
    if (best === null || rank < best.rank) best = { item, rank }
  }
  return best?.item ?? null
}
