import type { DraftFile, DraftSummary, Refused } from "@daive/sdk/contracts"
import {
  type DraftSnapshot,
  type Drafts,
  draftFileDigest,
  makeDrafts,
  PluginContext,
} from "@daive/sdk/server"
import { Context, Effect, Layer, Path, Schema, Stream } from "effect"
import { printDocument, WorkflowDocument } from "../../shared/document.ts"
import type { WorkflowFile } from "../domain/defs.ts"

/** The file of a workflow in its draft's folder. */
export const DRAFT_FILE = "workflow.json"

/** The folder of the drafts, under the plugin's data folder (never in git). */
export const DRAFTS_FOLDER = "drafts"

/** The kind of the Author's sessions, in their origin: those about a draft follow it. */
export const AUTHOR_KIND = "author"

/** The name a draft is launched by, as an action only I launch: `workflow:draft-<id>`. */
export const DRAFT_PREFIX = "draft-"

export const draftActionName = (id: string): string => `${DRAFT_PREFIX}${id}`

/** The draft an action's name is about; `null` for a workflow of the project. */
export const draftOfName = (name: string): string | null =>
  name.startsWith(DRAFT_PREFIX) ? name.slice(DRAFT_PREFIX.length) : null

/** What a draft's origin says it edits: `workflow:<name>` is a workflow of mine. */
export const editedOf = (origin: string | null): string | null =>
  origin?.startsWith("workflow:") === true ? origin.slice("workflow:".length) : null

const decode = Schema.decodeUnknownExit(WorkflowDocument)

/** A draft's `workflow.json` read: its document, or why it is not one. */
export const documentOfText = (
  text: string,
): { readonly document: WorkflowDocument | null; readonly unreadable: string | null } => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return { document: null, unreadable: error instanceof Error ? error.message : String(error) }
  }
  const decoded = decode(parsed)
  return decoded._tag === "Success"
    ? { document: decoded.value, unreadable: null }
    : { document: null, unreadable: String(decoded.cause) }
}

/** Its title and line for the list, from `workflow.json` as it stands (half written, maybe). */
export const draftWordsOf = (
  files: ReadonlyArray<DraftFile>,
): { readonly title: string | null; readonly detail: string | null } => {
  const text = files.find((one) => one.path === DRAFT_FILE)?.content
  if (text === undefined) return { title: null, detail: null }
  try {
    const parsed = JSON.parse(text) as { label?: unknown; description?: unknown }
    const label = typeof parsed.label === "string" ? parsed.label.trim() : ""
    const description = typeof parsed.description === "string" ? parsed.description.trim() : ""
    return { title: label === "" ? null : label, detail: description === "" ? null : description }
  } catch {
    return { title: null, detail: null }
  }
}

/** A draft as a file of the workflows: named as the action that launches it. */
export const draftFileOf = (path: Path.Path, draft: DraftSnapshot): WorkflowFile => {
  const text = draft.files.find((one) => one.path === DRAFT_FILE)?.content ?? ""
  const read = documentOfText(text)
  return {
    name: draftActionName(draft.id),
    file: path.join(draft.folder, DRAFT_FILE),
    // The digest a write names as its `base`.
    digest: draftFileDigest(text),
    updatedAt: draft.changedAt,
    document: read.document,
    unreadable: read.unreadable,
  }
}

/**
 * The drafts of the bench: a folder `<data>/drafts/<id>/` holding `workflow.json`, made by my first
 * change at « New » (or by opening a workflow, a run, a template or a copy), written by the bench
 * and by Claude, kept once into the project's workflows.
 */
export class WorkflowDrafts extends Context.Service<
  WorkflowDrafts,
  {
    readonly drafts: Drafts
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    /** Every draft read as a file of the workflows (`draft-<id>`), at once and on every change. */
    readonly files: Stream.Stream<ReadonlyArray<WorkflowFile>>
    /** Makes the draft `id`, or gives the one already there as it is. */
    readonly create: (input: {
      readonly id: string
      readonly document: WorkflowDocument
      readonly origin: string | null
    }) => Effect.Effect<DraftSnapshot, Refused>
    /** The draft `id` as a file of the workflows; `Refused` when there is none. */
    readonly read: (id: string) => Effect.Effect<WorkflowFile, Refused>
    /** The draft's text written; its new digest. */
    readonly write: (
      id: string,
      document: WorkflowDocument,
      base: string | null,
    ) => Effect.Effect<string, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-workflows/WorkflowDrafts") {
  static readonly layer = Layer.effect(
    WorkflowDrafts,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const path = yield* Path.Path
      const drafts = yield* makeDrafts({
        root: path.join(context.dataDirectory, DRAFTS_FOLDER),
        authorKind: AUTHOR_KIND,
        summaryOf: draftWordsOf,
        follows: (file) => file === DRAFT_FILE,
      })

      const read = Effect.fn("workflows.WorkflowDrafts.read")(function* (id: string) {
        return draftFileOf(path, yield* drafts.read(id))
      })

      const files = drafts.changes.pipe(
        Stream.mapEffect((all) =>
          Effect.forEach(all, (one) => Effect.option(read(one.id))).pipe(
            Effect.map((read) => read.flatMap((one) => (one._tag === "Some" ? [one.value] : []))),
          ),
        ),
      )

      const create = Effect.fn("workflows.WorkflowDrafts.create")(function* (input: {
        readonly id: string
        readonly document: WorkflowDocument
        readonly origin: string | null
      }) {
        return yield* drafts.create({
          id: input.id,
          files: [{ path: DRAFT_FILE, content: printDocument(input.document) }],
          origin: input.origin,
        })
      })

      const write = Effect.fn("workflows.WorkflowDrafts.write")(function* (
        id: string,
        document: WorkflowDocument,
        base: string | null,
      ) {
        return yield* drafts.write(id, DRAFT_FILE, printDocument(document), base)
      })

      const discard = Effect.fn("workflows.WorkflowDrafts.discard")(function* (id: string) {
        yield* drafts.discard(id)
      })

      return WorkflowDrafts.of({
        drafts,
        changes: drafts.changes,
        files,
        create,
        read,
        write,
        discard,
      })
    }),
  )
}
