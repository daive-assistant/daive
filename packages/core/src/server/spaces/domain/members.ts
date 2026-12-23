import {
  type Link,
  type SpaceFollow,
  type SpaceTarget,
  summaryOf,
  type TargetRef,
  type TargetSnapshot,
  type TargetSummary,
  targetKey,
} from "@daive/sdk/contracts"

/** What the members of a space are found in: the targets published now, and the links. */
export interface Published {
  /** Every target published, by the whole name of its kind, in its order. */
  readonly targets: ReadonlyMap<string, ReadonlyArray<TargetSnapshot>>
  /** The links of the target of that key, with their other end. */
  readonly linksOf: (ref: TargetRef) => ReadonlyArray<{
    readonly link: Pick<Link, "relation" | "certainty">
    readonly other: TargetRef
  }>
}

export interface Members {
  /** Those followed first, each kind in its order, then those linked to them. */
  readonly targets: ReadonlyArray<SpaceTarget>
  /**
   * The targets linked for sure to those it follows, published now or not: their plugins are asked
   * to read them, for as long as they are linked.
   */
  readonly linked: ReadonlyArray<TargetRef>
}

/** A kind of a plugin: the core's own (`workspace`, `worktree`) are places, never members. */
const isPluginKind = (kind: string): boolean => kind.includes(".")

const bare = (ref: TargetRef, label: string): TargetSummary => ({
  ref,
  label,
  title: "",
  url: null,
  href: null,
  stages: [],
})

/**
 * What a space that follows `follows` holds now: the targets of its groups followed whole, those
 * followed one by one, and the targets of another kind linked to them (the merge requests of its
 * issues, whoever wrote them). A link between two targets of one kind (an issue that blocks
 * another) brings nothing in. A group followed `linked` adds nothing by itself. Pure.
 */
export const membersOf = (follows: ReadonlyArray<SpaceFollow>, published: Published): Members => {
  const held = new Map<string, TargetSnapshot>()
  for (const targets of published.targets.values()) {
    for (const target of targets) held.set(targetKey(target.ref), target)
  }
  const followed = new Map<string, TargetSummary>()
  const groups = new Map<string, Set<string>>()
  for (const follow of follows) {
    if (follow._tag === "Group") {
      if (follow.only === "linked") continue
      groups.set(follow.kind, (groups.get(follow.kind) ?? new Set()).add(follow.group))
      continue
    }
    const key = targetKey(follow.ref)
    const now = held.get(key)
    followed.set(key, now === undefined ? bare(follow.ref, follow.label) : summaryOf(now))
  }
  for (const [kind, ids] of groups) {
    for (const target of published.targets.get(kind) ?? []) {
      if (target.groups?.some((group) => ids.has(group)) !== true) continue
      const key = targetKey(target.ref)
      if (!followed.has(key)) followed.set(key, summaryOf(target))
    }
  }
  const wanted = new Map<string, TargetRef>()
  const linked = new Map<
    string,
    { target: TargetSummary; to: Map<string, SpaceTarget["linkedTo"][number]> }
  >()
  const ties = new Map<string, Map<string, SpaceTarget["linkedTo"][number]>>()
  for (const [key, target] of followed) {
    for (const { link, other } of published.linksOf(target.ref)) {
      if (!isPluginKind(other.kind) || other.kind === target.ref.kind) continue
      const otherKey = targetKey(other)
      const snapshot = held.get(otherKey)
      if (link.certainty === "certain") wanted.set(otherKey, other)
      if (snapshot === undefined) continue
      const tie = { key, certainty: link.certainty }
      const into = followed.has(otherKey)
        ? (ties.get(otherKey) ?? new Map())
        : (linked.get(otherKey)?.to ?? new Map())
      const before = into.get(key)
      if (before === undefined || before.certainty === "guessed") into.set(key, tie)
      if (followed.has(otherKey)) ties.set(otherKey, into)
      else linked.set(otherKey, { target: summaryOf(snapshot), to: into })
    }
  }
  return {
    targets: [
      ...[...followed].map(
        ([key, target]): SpaceTarget => ({
          target,
          followed: true,
          linkedTo: [...(ties.get(key)?.values() ?? [])],
        }),
      ),
      ...[...linked.values()].map(
        ({ target, to }): SpaceTarget => ({ target, followed: false, linkedTo: [...to.values()] }),
      ),
    ],
    linked: [...wanted.values()],
  }
}

/**
 * What each kind must keep reading for `spaces`: the groups they follow, whole or linked only, and
 * the targets linked to theirs, by the whole name of the kind, in a steady order.
 */
export const askedOf = (
  spaces: ReadonlyArray<{
    readonly follows: ReadonlyArray<SpaceFollow>
    readonly linked: ReadonlyArray<TargetRef>
  }>,
): ReadonlyMap<
  string,
  {
    readonly groups: ReadonlyArray<string>
    readonly targets: ReadonlyArray<{ readonly id: string; readonly label: string | null }>
  }
> => {
  const asked = new Map<string, { groups: Set<string>; targets: Map<string, string | null> }>()
  const of = (kind: string) => {
    const known = asked.get(kind) ?? {
      groups: new Set<string>(),
      targets: new Map<string, string | null>(),
    }
    asked.set(kind, known)
    return known
  }
  for (const { follows, linked } of spaces) {
    for (const follow of follows) {
      if (follow._tag === "Group") of(follow.kind).groups.add(follow.group)
      else of(follow.ref.kind).targets.set(follow.ref.id, follow.label)
    }
    for (const ref of linked) {
      const { targets } = of(ref.kind)
      if (!targets.has(ref.id)) targets.set(ref.id, null)
    }
  }
  return new Map(
    [...asked].map(([kind, { groups, targets }]) => [
      kind,
      {
        groups: [...groups].toSorted(),
        targets: [...targets]
          .map(([id, label]) => ({ id, label }))
          .toSorted((a, b) => a.id.localeCompare(b.id)),
      },
    ]),
  )
}
