import { MyScript } from "@daive/plugin-scripts/shared"
import { DraftFile, DraftSummary, Issue, OutputSpec, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { PackageTypes } from "./packages.ts"
import { FormAnswer, TemplateInfo, TemplateName, Values } from "./template.ts"

/** What the editor shows: a draft, or a template of mine. */
export const Subject = Schema.Union([
  Schema.Struct({ draft: Schema.String }),
  Schema.Struct({ template: TemplateName }),
])
export type Subject = typeof Subject.Type

/** A template compiled, as a frame holds it (`frame.ts`). */
export const Code = Schema.Struct({
  js: Schema.String,
  css: Schema.String,
  jsHash: Schema.String,
  cssHash: Schema.String,
})

/** Something wrong in the code, where it is when that is known (1-based). */
export const Problem = Schema.Struct({
  file: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Number),
  column: Schema.NullOr(Schema.Number),
  /** The compiler's own words, in English. */
  message: Schema.String,
})
export type Problem = typeof Problem.Type

/** What compiling gives: `digest` is that of the code it was made from. */
export const Compilation = Schema.TaggedUnion({
  Compiled: { digest: Schema.String, code: Code },
  Failed: { digest: Schema.String, problems: Schema.Array(Problem) },
})
export type Compilation = typeof Compilation.Type

/** The folder of a draft or of a template, as the editor follows it. */
export const SourceState = Schema.TaggedUnion({
  Source: {
    /** Every file Daive reads of it, by path. */
    files: Schema.Array(DraftFile),
    issues: Schema.Array(Issue),
    /** The digest of its code (`src/`): what a compilation is of. */
    digest: Schema.String,
    /** The last compilation others show; `null` without one, and for a draft. */
    compiled: Schema.NullOr(Schema.Struct({ digest: Schema.String, at: Schema.Number })),
  },
  Gone: { savedAs: Schema.NullOr(Schema.String) },
})
export type SourceState = typeof SourceState.Type
export type Source = Extract<SourceState, { _tag: "Source" }>

/** What a render shows: a view, with the code it showed with, or the text a Markdown template gave. */
export const RenderContent = Schema.TaggedUnion({
  View: { code: Code },
  Markdown: { text: Schema.String },
})
export type RenderContent = typeof RenderContent.Type

/** A template Claude showed in a conversation, or a run shows: what it was given then. */
export const Render = Schema.Struct({
  template: TemplateName,
  title: Schema.String,
  inputs: Values,
  data: Values,
  /** The run its data comes from. */
  run: Schema.NullOr(Schema.String),
  /** How its code stands to the template's of now. */
  now: Schema.Literals(["same", "changed", "gone"]),
  /** What it gives back when it is a form; `null`: it only shows. */
  outputs: Schema.NullOr(Schema.Array(OutputSpec)),
  content: RenderContent,
})
export type Render = typeof Render.Type

/** The calls of the templates' pages and of the card of a conversation. */
export class TemplatesRpcs extends RpcGroup.make(
  /** My templates, at once, then on every change of a folder or of a compilation. */
  Rpc.make("WatchTemplates", { success: Schema.Array(TemplateInfo), stream: true }),
  /** My scripts, for what a template reads. */
  Rpc.make("WatchDataScripts", { success: Schema.Array(MyScript), stream: true }),
  Rpc.make("WatchDrafts", { success: Schema.Array(DraftSummary), stream: true }),
  /** Makes the draft `id` with `files`, or a copy of the template `from`. */
  Rpc.make("CreateDraft", {
    payload: {
      id: Schema.String,
      files: Schema.Array(DraftFile),
      from: Schema.NullOr(TemplateName),
      origin: Schema.NullOr(Schema.String),
    },
    success: Schema.Struct({ id: Schema.String }),
    error: Refused,
  }),
  Rpc.make("DiscardDraft", { payload: { id: Schema.String }, error: Refused }),
  /** The folder the editor shows, at once and on every change; `Gone` last. */
  Rpc.make("WatchSource", {
    payload: { subject: Subject },
    success: SourceState,
    error: Refused,
    stream: true,
  }),
  /**
   * Writes the file `path`, or deletes it (`content: null`). `base`: the text the editor read there
   * (empty for a new file), refused when it says something else now; `null` writes over it.
   */
  Rpc.make("WriteFile", {
    payload: {
      subject: Subject,
      path: Schema.String,
      content: Schema.NullOr(Schema.String),
      base: Schema.NullOr(Schema.String),
    },
    error: Refused,
  }),
  /** The first save of a draft, under the name its folder keeps: compiled if it can be. */
  Rpc.make("SaveDraft", {
    payload: { id: Schema.String, name: Schema.String },
    success: Schema.Struct({ name: TemplateName }),
    error: Refused,
  }),
  Rpc.make("DeleteTemplate", { payload: { name: TemplateName }, error: Refused }),
  /** The code as it is now, compiled for the preview: nobody else shows it. */
  Rpc.make("ListPreview", {
    payload: { subject: Subject, digest: Schema.String },
    success: Compilation,
    error: Refused,
  }),
  /**
   * The declarations of those of `names` that a view may import and that are installed, for the
   * editor to complete and check with; the others are left out.
   */
  Rpc.make("ListPackageTypes", {
    payload: { names: Schema.Array(Schema.String) },
    success: Schema.Array(PackageTypes),
  }),
  /** Compiles the template: from now on this is what is shown wherever it is. */
  Rpc.make("CompileTemplate", {
    payload: { name: TemplateName },
    success: Compilation,
    error: Refused,
  }),
  /** What the card of a call of `render` shows. */
  Rpc.make("ListRender", {
    payload: { id: Schema.String },
    success: Render,
    error: Refused,
  }),
  /** What the run `run` of a form or a page shows, while it waits for me. */
  Rpc.make("ListFormRender", {
    payload: { run: Schema.String },
    success: Render,
    error: Refused,
  }),
  /**
   * My answer to the run `run` of a form or a page: its outputs, checked (refused with an issue per
   * wrong one, the form still waiting), or its error, which fails the run.
   */
  Rpc.make("AnswerForm", {
    payload: { run: Schema.String, answer: FormAnswer },
    error: Refused,
  }),
  /** The author docked beside the editor, or the one held already. */
  Rpc.make("OpenAuthor", {
    payload: {
      subject: Subject,
      title: Schema.optionalKey(Schema.String),
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
  /** "Create with Claude": the draft `id`, its author opened, my words sent to it. */
  Rpc.make("CreateWithClaude", {
    payload: { id: Schema.String, words: Schema.String, markdown: Schema.Boolean },
    success: Schema.Struct({ id: Schema.String, session: Schema.String }),
    error: Refused,
  }),
) {}
