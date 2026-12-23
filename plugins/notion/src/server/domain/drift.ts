import type { DriftField } from "../../shared/index.ts"

/** What changed in a page since a session read it. Pure. */

/** A page as a session was given it, or as it is now. */
export interface PageSnapshot {
  readonly title: string
  /** The name of its status; `null` without one. */
  readonly status: string | null
  /** Its text as Notion writes it. */
  readonly text: string
}

/** What moved from `before` to `now`, in the order of `DRIFT_FIELDS`. A difference of blanks is none. */
export const driftOf = (_before: PageSnapshot, _now: PageSnapshot): ReadonlyArray<DriftField> => []

/** The lines that changed, as a unified patch the SDK's `parsePatch` reads; `""` when none did. */
export const patchOf = (_before: string, _now: string): string => ""

/** A write of Daive's own, as it changes what a session knows of the page. */
export type OwnWrite =
  | { readonly _tag: "Replace"; readonly old: string; readonly new: string }
  | { readonly _tag: "Insert"; readonly text: string; readonly after: string | null }
  | { readonly _tag: "Status"; readonly status: string | null }

/**
 * What the page should be after `write`, from what the session was given: the new start, so that
 * Daive's own write is no drift and a colleague's change beside it still is.
 */
export const expectedAfter = (before: PageSnapshot, _write: OwnWrite): PageSnapshot => before
