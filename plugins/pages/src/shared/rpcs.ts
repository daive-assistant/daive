import { MyScript } from "@daive/plugin-scripts/shared"
import { Compilation, TemplateFile, TemplateInfo, Values } from "@daive/plugin-templates/shared"
import {
  DraftFile,
  DraftSummary,
  Issue,
  Refused,
  TargetRef,
  TargetSummary,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { PageDocument } from "./page.ts"

/** A page of mine, as its file and what it names are now. */
export const PageEntry = Schema.Struct({
  /** The file's name without `.json`. */
  name: Schema.String,
  /** Its path. */
  file: Schema.String,
  /** `null`: the file does not read (an issue says why). */
  document: Schema.NullOr(PageDocument),
  /** The fingerprint of the file as read: a save or a removal names it as its `base`. */
  digest: Schema.String,
  /** The template it shows; `null` when there is none of that name. */
  view: Schema.NullOr(TemplateInfo),
  script: Schema.NullOr(MyScript),
  /** Why it does not open; none: it does. */
  issues: Schema.Array(Issue),
})
export type PageEntry = typeof PageEntry.Type

/** What the pages of the plugin show. */
export const PagesState = Schema.Struct({
  pages: Schema.Array(PageEntry),
  /** My templates and my scripts, to join them by hand. */
  views: Schema.Array(TemplateInfo),
  scripts: Schema.Array(MyScript),
})
export type PagesState = typeof PagesState.Type

/** The view a draft shows: its own, written in it, or one of my templates. */
export const DraftView = Schema.Struct({
  /** `null`: written in the draft, for a new template. */
  name: Schema.NullOr(Schema.String),
  /** It is written in the draft: saving it writes the template. */
  own: Schema.Boolean,
  /** It is not the template it was copied from any more. */
  changed: Schema.Boolean,
  /** Its files, its samples among them, which the preview shows it with. */
  files: Schema.Array(DraftFile),
  file: Schema.NullOr(TemplateFile),
  issues: Schema.Array(Issue),
  /** The digest of its code: what a compilation is of. */
  digest: Schema.String,
})
export type DraftView = typeof DraftView.Type

/** The script a draft joins, the same way. */
export const DraftScript = Schema.Struct({
  name: Schema.NullOr(Schema.String),
  own: Schema.Boolean,
  changed: Schema.Boolean,
  /** Its program, to read; empty for one of my scripts, read in its own editor. */
  code: Schema.String,
  script: MyScript,
})
export type DraftScript = typeof DraftScript.Type

/** A draft: a new page, or a working copy of one of mine. */
export const DraftState = Schema.TaggedUnion({
  Draft: {
    /** The page it is a copy of; `null` for a new one. */
    page: Schema.NullOr(Schema.String),
    /** `null`: `page.json` does not read (an issue says why). */
    document: Schema.NullOr(PageDocument),
    /** The fingerprint of `page.json`, the `base` of a write. */
    digest: Schema.String,
    view: Schema.NullOr(DraftView),
    script: Schema.NullOr(DraftScript),
    issues: Schema.Array(Issue),
  },
  Gone: { savedAs: Schema.NullOr(Schema.String) },
})
export type DraftState = typeof DraftState.Type
export type Draft = Extract<DraftState, { readonly _tag: "Draft" }>

/** The target a page opened on, and what it gives the view. */
export const Prefill = Schema.Struct({
  target: TargetSummary,
  values: Values,
})
export type Prefill = typeof Prefill.Type

/**
 * The calls of the pages. None launches anything nor approves a script: a page's script is launched
 * by the core's own `Launch`, from my gesture, as from anywhere else.
 */
export class PagesRpcs extends RpcGroup.make(
  /** My pages, my templates and my scripts, at once, then on every change of one. */
  Rpc.make("WatchPages", { success: PagesState, stream: true }),
  /** The code of the view of the page `name`, compiled; `digest` makes another read of another code. */
  Rpc.make("ListView", {
    payload: { name: Schema.String, digest: Schema.String },
    success: Compilation,
    error: Refused,
  }),
  /** What the target gives the view of the page `name`, read now. */
  Rpc.make("ListPrefill", {
    payload: { name: Schema.String, target: TargetRef },
    success: Prefill,
    error: Refused,
  }),
  /**
   * Writes the page `name`: a new one with `previous: null`, else over the page `previous` read as
   * `base`, renamed when `name` is another. Refused with its issues, when the name is taken, and
   * when the file changed since.
   */
  Rpc.make("SavePage", {
    payload: {
      previous: Schema.NullOr(Schema.String),
      name: Schema.String,
      document: PageDocument,
      base: Schema.NullOr(Schema.String),
    },
    error: Refused,
  }),
  /** Deletes the file `name`, read as `base`; its template and its script stay. */
  Rpc.make("DeletePage", {
    payload: { name: Schema.String, base: Schema.String },
    error: Refused,
  }),
  Rpc.make("WatchDrafts", { success: Schema.Array(DraftSummary), stream: true }),
  Rpc.make("WatchDraft", {
    payload: { id: Schema.String },
    success: DraftState,
    error: Refused,
    stream: true,
  }),
  /** The code of the draft's own view, compiled for its preview. */
  Rpc.make("ListDraftView", {
    payload: { id: Schema.String, digest: Schema.String },
    success: Compilation,
    error: Refused,
  }),
  /** Writes `page.json` of a draft, read as `base`. */
  Rpc.make("WriteDraft", {
    payload: { id: Schema.String, document: PageDocument, base: Schema.String },
    error: Refused,
  }),
  /** The working copy of the page `name`: the one there is, else a new one. */
  Rpc.make("EditPage", {
    payload: { name: Schema.String },
    success: Schema.Struct({ id: Schema.String }),
    error: Refused,
  }),
  /**
   * Puts the draft's view, its script and its page in their places. A new page's three take `name`,
   * refused when one is taken; a working copy goes back to where it came from. It approves nothing.
   */
  Rpc.make("SaveDraft", {
    payload: { id: Schema.String, name: Schema.String },
    success: Schema.Struct({ name: Schema.String }),
    error: Refused,
  }),
  Rpc.make("DiscardDraft", { payload: { id: Schema.String }, error: Refused }),
  /** Claude docked beside the draft. */
  Rpc.make("OpenAuthor", {
    payload: {
      id: Schema.String,
      title: Schema.optionalKey(Schema.String),
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
  /** The new draft `id`, its author opened on it, `words` sent. */
  Rpc.make("CreateWithClaude", {
    payload: { id: Schema.String, words: Schema.String },
    success: Schema.Struct({ id: Schema.String, session: Schema.String }),
    error: Refused,
  }),
) {}
