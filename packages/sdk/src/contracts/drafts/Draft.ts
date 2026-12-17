import { Schema } from "effect"

/**
 * A plugin's draft: a folder `<plugin data>/drafts/<id>/` holding what an editor makes before its
 * first save names it (an agent's JSON). Claude's author session works in it; the editor follows
 * it live; the first save moves it where the thing lives and the session follows
 * (`Sessions.relocate`).
 */

const DRAFT_ID_PATTERN = /^[a-z0-9]{6,32}$/

/** A draft's id: lower case letters and digits, as `newDraftId` writes it. */
export const DraftId = Schema.String.check(Schema.isPattern(DRAFT_ID_PATTERN))
export type DraftId = typeof DraftId.Type

/** Whether `id` is a draft's id, before any path is made of it. */
export const isDraftId = (id: string): boolean => DRAFT_ID_PATTERN.test(id)

/** A draft's id: the moment in base 36, then random letters, so that a listing sorts by age. */
export const newDraftId = (now: number, random: number): string =>
  `${Math.max(0, Math.floor(now)).toString(36)}${Math.floor(random * 36 ** 6)
    .toString(36)
    .padStart(6, "0")}`.slice(0, 32)

/** A file of a draft, relative to its folder (`/` between segments), with its text. */
export const DraftFile = Schema.Struct({ path: Schema.String, content: Schema.String })
export type DraftFile = typeof DraftFile.Type

/** A draft as its list shows it ("Drafts": take up again, throw away). */
export const DraftSummary = Schema.Struct({
  id: Schema.String,
  /** Its title as its files say it (a label, a name), `null` before one is written. */
  title: Schema.NullOr(Schema.String),
  /** One line of what it is about (a description), `null` without one. */
  detail: Schema.NullOr(Schema.String),
  /** What it was made from, in the plugin's words: `template:<id>`, `copy:<name>`, `null`. */
  origin: Schema.NullOr(Schema.String),
  createdAt: Schema.Number,
  /** The latest change of its files (Claude's, the editor's). */
  changedAt: Schema.Number,
})
export type DraftSummary = typeof DraftSummary.Type

/** What the folder of a draft holds now, as its editor follows it. */
export const DraftFolderEvent = Schema.TaggedUnion({
  Files: {
    folder: Schema.String,
    files: Schema.Array(DraftFile),
    /** The fingerprint of its files, together. */
    digest: Schema.String,
    changedAt: Schema.Number,
  },
  /** The draft is gone: saved as `savedAs` (its key where it lives now), or thrown away (`null`). */
  Gone: { savedAs: Schema.NullOr(Schema.String) },
})
export type DraftFolderEvent = typeof DraftFolderEvent.Type

const DRAFT_LABEL = "draft:"

/**
 * The origin label of an author session about the draft `id`: what ties the conversation to the
 * open editor until the first save gives it the thing's own key.
 */
export const draftLabelOf = (id: string): string => `${DRAFT_LABEL}${id}`

/** The draft an origin label is about, `null` for another label. */
export const draftOfLabel = (label: string | null | undefined): string | null =>
  label?.startsWith(DRAFT_LABEL) === true ? label.slice(DRAFT_LABEL.length) : null
