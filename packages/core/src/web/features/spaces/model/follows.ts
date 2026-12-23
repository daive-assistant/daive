import type { Space, SpaceDraft, SpaceFollow, TargetKindInfo, Text } from "@daive/sdk/contracts"
import { followKey } from "@daive/sdk/contracts"

/** What a space may follow, as its form offers it. Pure. */

export interface FollowOption {
  /** `followKey` of the group. */
  readonly key: string
  readonly kind: string
  readonly group: string
  readonly label: string
  /** What it brings ("Issues"): two plugins may both call theirs a project. */
  readonly what: Text
}

/** Every group the kinds offer now. */
export const optionsOf = (
  kinds: ReadonlyArray<Pick<TargetKindInfo, "kind" | "groups" | "plural">>,
): ReadonlyArray<FollowOption> =>
  kinds.flatMap(({ kind, groups, plural }) =>
    (groups?.items ?? []).map(({ id, label }) => ({
      key: `group:${kind}:${id}`,
      kind,
      group: id,
      label,
      what: plural,
    })),
  )

type Only = "all" | "linked"

/** The keys of the groups `follows` holds followed `only` so. */
export const groupKeys = (follows: ReadonlyArray<SpaceFollow>, only: Only): ReadonlyArray<string> =>
  follows.flatMap((follow) =>
    follow._tag === "Group" && follow.only === only ? [followKey(follow)] : [],
  )

/**
 * `follows` once the groups followed `only` so are `keys`: those already there stay as they are,
 * even when their plugin no longer offers them; a group followed one way leaves the other.
 */
export const withGroups = (
  follows: ReadonlyArray<SpaceFollow>,
  only: Only,
  keys: ReadonlyArray<string>,
  options: ReadonlyArray<FollowOption>,
): ReadonlyArray<SpaceFollow> => {
  const kept = follows.filter(
    (follow) =>
      follow._tag === "Target" ||
      (follow.only === only ? keys.includes(followKey(follow)) : !keys.includes(followKey(follow))),
  )
  const known = new Set(kept.map(followKey))
  const added = keys.flatMap((key): ReadonlyArray<SpaceFollow> => {
    const option = options.find((one) => one.key === key)
    if (known.has(key) || option === undefined) return []
    return [{ _tag: "Group", kind: option.kind, group: option.group, label: option.label, only }]
  })
  return [...kept, ...added]
}

export const NEW_SPACE: SpaceDraft = { name: "", note: "", follows: [], workspace: null }

export const draftOf = (space: Space): SpaceDraft => ({
  name: space.name,
  note: space.note,
  follows: space.follows,
  workspace: space.workspace,
})

/** The name a space takes when I give none: that of the first thing it follows. */
export const nameOf = (draft: SpaceDraft): string => {
  const typed = draft.name.trim()
  return typed === "" ? (draft.follows[0]?.label.trim() ?? "") : typed
}
