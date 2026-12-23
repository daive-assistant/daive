import {
  type FollowState,
  followKey,
  type Link,
  type RunSummary,
  type SpaceFollow,
  type SpaceTarget,
  type SuggestedGroup,
  summaryOf,
  type TargetKindInfo,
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
  /** How many targets each thing it follows brings by itself, by its key. */
  readonly brought: ReadonlyMap<string, number>
  /** Its targets published now, each once, as their kind says them. */
  readonly snapshots: ReadonlyArray<TargetSnapshot>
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
 * What a space that follows `follows` holds now: the targets of its groups followed whole, those its
 * views list, those followed one by one, and the targets of another kind linked to them (the merge requests of its
 * issues, whoever wrote them). A link between two targets of one kind (an issue that blocks
 * another) brings nothing in. A group followed `linked` adds nothing by itself. Pure.
 */
export const membersOf = (follows: ReadonlyArray<SpaceFollow>, published: Published): Members => {
  const held = new Map<string, TargetSnapshot>()
  for (const targets of published.targets.values()) {
    for (const target of targets) held.set(targetKey(target.ref), target)
  }
  const followed = new Map<string, TargetSummary>()
  const brought = new Map<string, number>()
  for (const follow of follows) {
    if (follow._tag !== "Target") continue
    const key = targetKey(follow.ref)
    const now = held.get(key)
    followed.set(key, now === undefined ? bare(follow.ref, follow.label) : summaryOf(now))
    brought.set(followKey(follow), 1)
  }
  for (const follow of follows) {
    if (follow._tag === "Target" || (follow._tag === "Group" && follow.only === "linked")) continue
    const those = (published.targets.get(follow.kind) ?? []).filter((target) =>
      follow._tag === "Group"
        ? target.groups?.includes(follow.group)
        : target.views?.includes(follow.view),
    )
    brought.set(followKey(follow), those.length)
    for (const target of those) {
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
    brought,
    snapshots: [...followed.keys(), ...linked.keys()].flatMap((key) => {
      const snapshot = held.get(key)
      return snapshot === undefined ? [] : [snapshot]
    }),
  }
}

/** What each of `follows` brings (`brought`), and whether its kind still offers it. Pure. */
export const statesOf = (
  follows: ReadonlyArray<SpaceFollow>,
  brought: ReadonlyMap<string, number>,
  kinds: ReadonlyArray<TargetKindInfo>,
): ReadonlyArray<FollowState> =>
  follows.map((follow) => {
    const key = followKey(follow)
    const targets = brought.get(key) ?? 0
    const info =
      follow._tag === "Target" ? undefined : kinds.find((one) => one.kind === follow.kind)
    // A kind that is not there yet says nothing; a group read by nobody else may not be offered.
    const gone =
      info === undefined || targets > 0
        ? false
        : follow._tag === "View"
          ? !info.views.some((view) => view.id === follow.view)
          : follow._tag === "Group" &&
            follow.only === "all" &&
            (info.groups?.items.length ?? 0) > 0 &&
            !info.groups?.items.some((group) => group.id === follow.group)
    return { key, targets, gone }
  })

/** The workspaces `snapshots` and `runs` are in, the one with most of them first. Pure. */
export const workspacesOf = (
  snapshots: ReadonlyArray<Pick<TargetSnapshot, "workspace">>,
  runs: ReadonlyArray<Pick<RunSummary, "placement">>,
): ReadonlyArray<string> => {
  const counts = new Map<string, number>()
  const count = (workspace: string) => counts.set(workspace, (counts.get(workspace) ?? 0) + 1)
  for (const { workspace } of snapshots) if (workspace._tag === "Found") count(workspace.workspace)
  // A run may need no workspace.
  for (const { placement } of runs) if (placement.workspace !== null) count(placement.workspace)
  return [...counts].toSorted(([, a], [, b]) => b - a).map(([workspace]) => workspace)
}

/** How many groups a preview suggests at most. */
const SUGGESTED = 5

/**
 * The groups worth following beside `follows`, `linked` only: those of a kind the space does not
 * follow yet, whose targets are in a workspace it touches or linked to what it follows (the
 * repository of a project's issues). The one with most of them first. Pure.
 */
export const suggestedOf = (
  follows: ReadonlyArray<SpaceFollow>,
  members: Pick<Members, "snapshots">,
  published: Pick<Published, "targets">,
  kinds: ReadonlyArray<TargetKindInfo>,
): ReadonlyArray<SuggestedGroup> => {
  if (follows.length === 0) return []
  const known = new Set(
    follows.map((follow) => (follow._tag === "Target" ? follow.ref.kind : follow.kind)),
  )
  const touched = new Set(workspacesOf(members.snapshots, []))
  const inside = new Set(members.snapshots.map((one) => targetKey(one.ref)))
  return kinds
    .flatMap(({ kind, groups }) => {
      if (groups === undefined || known.has(kind)) return []
      const counts = new Map<string, number>()
      for (const target of published.targets.get(kind) ?? []) {
        const near =
          inside.has(targetKey(target.ref)) ||
          (target.workspace._tag === "Found" && touched.has(target.workspace.workspace))
        if (!near) continue
        for (const group of target.groups ?? []) counts.set(group, (counts.get(group) ?? 0) + 1)
      }
      return groups.items.flatMap(({ id, label }) => {
        const count = counts.get(id) ?? 0
        return count === 0 ? [] : [{ kind, group: id, label, count }]
      })
    })
    .toSorted((a, b) => b.count - a.count)
    .slice(0, SUGGESTED)
    .map(({ count: _, ...group }) => group)
}

/**
 * What each kind must keep reading for `spaces`: the groups they follow, whole or linked only, the
 * views, and the targets linked to theirs, by the whole name of the kind, in a steady order.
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
    readonly views: ReadonlyArray<string>
    readonly targets: ReadonlyArray<{ readonly id: string; readonly label: string | null }>
  }
> => {
  const asked = new Map<
    string,
    { groups: Set<string>; views: Set<string>; targets: Map<string, string | null> }
  >()
  const of = (kind: string) => {
    const known = asked.get(kind) ?? {
      groups: new Set<string>(),
      views: new Set<string>(),
      targets: new Map<string, string | null>(),
    }
    asked.set(kind, known)
    return known
  }
  for (const { follows, linked } of spaces) {
    for (const follow of follows) {
      if (follow._tag === "Group") of(follow.kind).groups.add(follow.group)
      else if (follow._tag === "View") of(follow.kind).views.add(follow.view)
      else of(follow.ref.kind).targets.set(follow.ref.id, follow.label)
    }
    for (const ref of linked) {
      const { targets } = of(ref.kind)
      if (!targets.has(ref.id)) targets.set(ref.id, null)
    }
  }
  return new Map(
    [...asked].map(([kind, { groups, views, targets }]) => [
      kind,
      {
        groups: [...groups].toSorted(),
        views: [...views].toSorted(),
        targets: [...targets]
          .map(([id, label]) => ({ id, label }))
          .toSorted((a, b) => a.id.localeCompare(b.id)),
      },
    ]),
  )
}
