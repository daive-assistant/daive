import { Schema } from "effect"
import { TargetRef, targetKey } from "./Target.ts"

/**
 * How sure a link is. `certain`: the source says so (a run produced this merge request).
 * `guessed`: inferred from a name (an issue key in a branch name). A guess is always shown as a
 * guess, and nothing that acts without the person relies on one.
 */
export const LinkCertainty = Schema.Literals(["certain", "guessed"])
export type LinkCertainty = typeof LinkCertainty.Type

/** A tie between two targets, whatever their plugins. */
export const Link = Schema.Struct({
  from: TargetRef,
  to: TargetRef,
  /** Read from `from` to `to`. The core's are `CORE_RELATIONS`; a plugin's are `<plugin>.<name>`. */
  relation: Schema.String,
  certainty: LinkCertainty,
  /** Who says so: `core` or a plugin's id. */
  source: Schema.String,
  /** The run that made it (`produced` only). */
  run: Schema.optionalKey(Schema.String),
})
export type Link = typeof Link.Type

/** The relations the core itself puts in the link index. */
export const CORE_RELATIONS = {
  /** A target → the workspace it belongs to (its kind found one); a worktree → its workspace. */
  in: "in",
  /** A target a run worked on (each of `Run.targets`, and its worktree) → a target it produced (`Run.produced`). */
  produced: "produced",
} as const

/** The other end of `link` seen from `ref`, or `null` when `ref` is neither end. */
export const otherEndOf = (link: Link, ref: TargetRef): TargetRef | null => {
  const key = targetKey(ref)
  if (targetKey(link.from) === key) return link.to
  if (targetKey(link.to) === key) return link.from
  return null
}
