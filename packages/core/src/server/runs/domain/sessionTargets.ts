import {
  type Link,
  type LinkCertainty,
  otherEndOf,
  type TargetRef,
  targetKey,
  WORKSPACE_KIND,
  WORKTREE_KIND,
} from "@daive/sdk/contracts"

/** A target a session works on, by reference, and how sure that is (`SessionTarget`). */
export interface SessionTargetRef {
  readonly ref: TargetRef
  readonly certainty: LinkCertainty
}

/** The core's own kinds: the session's header names its workspace and its worktree already. */
const isCoreKind = (ref: TargetRef) => ref.kind === WORKSPACE_KIND || ref.kind === WORKTREE_KIND

const lessSure = (a: LinkCertainty, b: LinkCertainty): LinkCertainty =>
  a === "certain" && b === "certain" ? "certain" : "guessed"

/** `found` once each, in their order; a target found twice is certain when either way is. */
const once = (found: ReadonlyArray<SessionTargetRef>): ReadonlyArray<SessionTargetRef> => {
  const byKey = new Map<string, SessionTargetRef>()
  for (const one of found) {
    if (isCoreKind(one.ref)) continue
    const key = targetKey(one.ref)
    // A key set again keeps its place.
    if (byKey.get(key)?.certainty !== "certain") byKey.set(key, one)
  }
  return [...byKey.values()]
}

/**
 * What a session works on first: what its run was launched on and produced (`direct`), then every
 * target linked to its worktree (the merge request and the issue it checks out), as sure as that
 * link.
 */
export const firstTargetsOf = (
  direct: ReadonlyArray<TargetRef>,
  worktree: TargetRef | null,
  worktreeLinks: ReadonlyArray<Link>,
): ReadonlyArray<SessionTargetRef> =>
  once([
    ...direct.map((ref) => ({ ref, certainty: "certain" as const })),
    ...(worktree === null
      ? []
      : worktreeLinks.flatMap((link) => {
          const other = otherEndOf(link, worktree)
          return other === null ? [] : [{ ref: other, certainty: link.certainty }]
        })),
  ])

/**
 * `first`, then the targets of another kind linked to one of them (a merge request's issue, an
 * issue's merge request), each as sure as both steps: one step only, and never the same kind (an
 * issue's parent and blockers are not what the session works on).
 */
export const sessionTargetsOf = (
  first: ReadonlyArray<SessionTargetRef>,
  linksOf: ReadonlyMap<string, ReadonlyArray<Link>>,
): ReadonlyArray<SessionTargetRef> =>
  once([
    ...first,
    ...first.flatMap(({ ref, certainty }) =>
      (linksOf.get(targetKey(ref)) ?? []).flatMap((link) => {
        const other = otherEndOf(link, ref)
        return other === null || other.kind === ref.kind
          ? []
          : [{ ref: other, certainty: lessSure(certainty, link.certainty) }]
      }),
    ),
  ])
