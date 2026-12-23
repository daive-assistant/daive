import {
  followKey,
  type Space,
  type SpaceDraft,
  type SpaceFollow,
  type TargetKindInfo,
  type Text,
} from "@daive/sdk/contracts"

/** What a space may follow, as its assistant and its form offer it. Pure. */

/** One thing to follow, as its plugin offers it now. */
export interface FollowOffer {
  /** `followKey` of `follow`. */
  readonly key: string
  readonly label: string
  readonly follow: SpaceFollow
}

/** The things of one sort a kind offers: its projects, its views. */
export interface OfferSection {
  readonly key: string
  readonly kind: string
  /** What one of them is ("Project"), `null` for a view of the kind itself. */
  readonly one: Text | null
  /** What several are, in the same way. */
  readonly several: Text | null
  /** What they bring ("Issues"): two plugins may both call theirs a project. */
  readonly brings: Text
  /** What I should know before I follow one. */
  readonly note: Text | null
  readonly offers: ReadonlyArray<FollowOffer>
}

type OfferingKind = Pick<TargetKindInfo, "kind" | "plugin" | "groups" | "views" | "plural">

/** Every group and view the kinds of the plugins offer now, by sort; none that is empty. */
export const sectionsOf = (
  kinds: ReadonlyArray<OfferingKind>,
  textOf: (text: Text) => string,
): ReadonlyArray<OfferSection> =>
  kinds.flatMap(({ kind, plugin, groups, views, plural }): ReadonlyArray<OfferSection> => {
    if (plugin === "core") return []
    const sections = new Map<string, OfferSection>()
    for (const { id, label, as, note } of groups?.items ?? []) {
      const key = `${kind}:${as === undefined ? "group" : JSON.stringify(as)}`
      const follow = { _tag: "Group", kind, group: id, label, only: "all" } as const
      const before = sections.get(key)
      sections.set(key, {
        key,
        kind,
        one: as ?? groups?.label ?? null,
        several: as ?? groups?.plural ?? null,
        brings: plural,
        note: note ?? null,
        offers: [...(before?.offers ?? []), { key: followKey(follow), label, follow }],
      })
    }
    const own = views.map(({ id, label }): FollowOffer => {
      const follow = { _tag: "View", kind, view: id, label: textOf(label) } as const
      return { key: followKey(follow), label: follow.label, follow }
    })
    return [
      ...sections.values(),
      ...(own.length === 0
        ? []
        : [
            {
              key: `${kind}:view`,
              kind,
              one: null,
              several: null,
              brings: plural,
              note: null,
              offers: own,
            },
          ]),
    ]
  })

/** `section` as a search shows it: how many more match than it shows. */
export interface FoundSection extends OfferSection {
  readonly left: number
}

/**
 * What of `sections` holds every word of `words` (all without one) and is not followed yet, `shown`
 * at most by section.
 */
export const foundIn = (
  sections: ReadonlyArray<OfferSection>,
  words: string,
  follows: ReadonlyArray<SpaceFollow>,
  shown: number,
): ReadonlyArray<FoundSection> => {
  const wanted = words
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "")
  const known = new Set(follows.map(followKey))
  return sections.flatMap((section) => {
    const found = section.offers.filter(
      ({ key, label }) =>
        !known.has(key) && wanted.every((word) => label.toLowerCase().includes(word)),
    )
    return found.length === 0
      ? []
      : [{ ...section, offers: found.slice(0, shown), left: Math.max(0, found.length - shown) }]
  })
}

/** The sort of the thing `key` names, `undefined` once its plugin no longer offers it. */
export const sectionWith = (
  sections: ReadonlyArray<OfferSection>,
  key: string,
): OfferSection | undefined =>
  sections.find((section) => section.offers.some((offer) => offer.key === key))

/** `follows` with `follow`, once. */
export const withFollow = (
  follows: ReadonlyArray<SpaceFollow>,
  follow: SpaceFollow,
): ReadonlyArray<SpaceFollow> =>
  follows.some((one) => followKey(one) === followKey(follow)) ? follows : [...follows, follow]

export const withoutFollow = (
  follows: ReadonlyArray<SpaceFollow>,
  key: string,
): ReadonlyArray<SpaceFollow> => follows.filter((one) => followKey(one) !== key)

/** `follows` once the group `key` is followed `only` so; its place stays. */
export const followedSo = (
  follows: ReadonlyArray<SpaceFollow>,
  key: string,
  only: "all" | "linked",
): ReadonlyArray<SpaceFollow> =>
  follows.map((one) => (one._tag === "Group" && followKey(one) === key ? { ...one, only } : one))

export const draftOf = (space: Space): SpaceDraft => ({
  name: space.name,
  note: space.note,
  follows: space.follows,
})

/** The name a space takes when I give none: that of the first thing it follows. */
export const nameOf = (draft: Pick<SpaceDraft, "name" | "follows">): string => {
  const typed = draft.name.trim()
  return typed === "" ? (draft.follows[0]?.label.trim() ?? "") : typed
}
