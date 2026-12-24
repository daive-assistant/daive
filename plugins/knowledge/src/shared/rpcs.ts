import { DraftId, Issue, Refused, TargetRef, Text, Trust, Value } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Ontology, OntologyRelation, OntologyType, Rename } from "./ontology.ts"
import { Batch, Found, Graph, Relation, Thing, ThingRow, Undone } from "./thing.ts"

/** Where the base stands: what the pages say when it cannot be read. */
export const BaseState = Schema.TaggedUnion({
  /** No password in the vault. */
  NotConnected: {},
  Unreachable: { message: Text },
  Connected: { version: Schema.String, edition: Schema.String },
})
export type BaseState = typeof BaseState.Type

/** The ontology as Daive holds it: its file, and its document when the file reads. */
export const OntologyState = Schema.Struct({
  /** `null`: no file yet, or one that does not read (`issues` says why). */
  document: Schema.NullOr(Ontology),
  issues: Schema.Array(Issue),
  /** Of the file as read; `null` when the project has none that reads. A save names it as its `base`. */
  digest: Schema.NullOr(Schema.String),
  file: Schema.String,
})
export type OntologyState = typeof OntologyState.Type

/** The draft of the ontology Claude and I write, or gone (saved, or thrown away). */
export const OntologyDraft = Schema.TaggedUnion({
  Draft: {
    id: Schema.String,
    state: OntologyState,
    /** The digest of the ontology it was made from; `null` when there was none. */
    from: Schema.NullOr(Schema.String),
  },
  Gone: { saved: Schema.Boolean },
})
export type OntologyDraft = typeof OntologyDraft.Type

/** A type or a relation the agent suggests: one or the other. */
export const Suggestion = Schema.Struct({
  id: Schema.String,
  at: Schema.Number,
  type: Schema.NullOr(OntologyType),
  relation: Schema.NullOr(OntologyRelation),
  why: Schema.String,
  session: Schema.NullOr(Schema.String),
  /** `outside`: it came from a session that read text anybody may have written. */
  trust: Trust,
})
export type Suggestion = typeof Suggestion.Type

/** An item that waits for the agent. */
export const InboxItem = Schema.Struct({
  /** `session:<id>`, `target:<kind>:<id>`, `note:<id>`. */
  id: Schema.String,
  what: Schema.Literals(["session", "target", "note"]),
  title: Schema.String,
  at: Schema.Number,
  outside: Schema.Boolean,
})
export type InboxItem = typeof InboxItem.Type

/** How the base is fed by itself: the agent, where it works, and whether it is paused. */
export const Feeding = Schema.Struct({
  agent: Schema.String,
  workspace: Schema.String,
  paused: Schema.Boolean,
  perDay: Schema.Int,
})
export type Feeding = typeof Feeding.Type

/** How many runs a day may feed the base at most. */
export const PER_DAY = { min: 1, max: 100 } as const

/** The id of the plugin's one rule, which feeds the base: the page asks the core whether it starts alone. */
export const FEEDING_RULE = "feeding"

/** What the home page says. */
export const Home = Schema.Struct({
  state: BaseState,
  ontology: OntologyState,
  /** How many things of each type, by its name: those the ontology lacks included. */
  counts: Schema.Record(Schema.String, Schema.Number),
  /** The latest things written, the newest first. */
  latest: Schema.Array(ThingRow),
  /** How many things contradict another: both sides count. */
  contradictions: Schema.Number,
  misfits: Schema.Number,
  /** The writes that are kept to be undone, the newest first. */
  batches: Schema.Array(Batch),
  suggestions: Schema.Array(Suggestion),
  inbox: Schema.Array(InboxItem),
  /** Whether Claude writes without asking in the base that is connected. */
  writesAlone: Schema.Boolean,
  /** The origin of the base: what `writesAlone` must list. */
  origin: Schema.String,
  /** `false`: the model does not answer, the search goes by words alone. */
  meaning: Schema.Boolean,
  feeding: Schema.NullOr(Feeding),
})
export type Home = typeof Home.Type

/** What the editor of a thing sends. */
export const ThingInput = Schema.Struct({
  type: Schema.String,
  title: Schema.String,
  text: Schema.NullOr(Schema.String),
  fields: Schema.Record(Schema.String, Value),
})
export type ThingInput = typeof ThingInput.Type

/** One end of a relation I write: a thing of the base, or a thing of my tools not there yet. */
export const EndInput = Schema.TaggedUnion({
  Thing: { id: Schema.String },
  Target: { ref: TargetRef },
})
export type EndInput = typeof EndInput.Type

/** A thing and what is one step from it. */
export const ThingPage = Schema.Struct({
  thing: Thing,
  /** One step around it, itself included. */
  around: Graph,
  /** The things it contradicts, or that contradict it. */
  contradicts: Schema.Array(Schema.String),
})
export type ThingPage = typeof ThingPage.Type

/** What an ontology would do to what the base holds. */
export const OntologyPreview = Schema.Struct({
  issues: Schema.Array(Issue),
  /** What would no longer fit: how many, of which type or relation, and the first reason. */
  misfits: Schema.Array(Schema.Struct({ name: Schema.String, count: Schema.Number, issue: Issue })),
  /** The base could not be read: nothing is known of what it holds. */
  unread: Schema.Boolean,
})
export type OntologyPreview = typeof OntologyPreview.Type

/** The RPCs of the Knowledge plugin, served on its own socket. */
export class KnowledgeRpcs extends RpcGroup.make(
  /** The whole home page, at once and then on every change; read again every 30 s while watched. */
  Rpc.make("WatchHome", { success: Home, stream: true }),

  // ——— The ontology ———
  /** What saving `document` would leave aside. Writes nothing. */
  Rpc.make("PreviewOntology", {
    payload: { document: Ontology, renames: Schema.Array(Rename) },
    success: OntologyPreview,
  }),
  /**
   * Saves the ontology in the project. `base`: the digest the editor read, refused when the file
   * changed since. `renames`: the things follow, in the base, first. `draft`: the draft it comes
   * from, gone once it is saved. Refused with its issues, by place.
   */
  Rpc.make("SaveOntology", {
    payload: {
      document: Ontology,
      base: Schema.NullOr(Schema.String),
      renames: Schema.Array(Rename),
      draft: Schema.NullOr(Schema.String),
    },
    success: OntologyState,
    error: Refused,
  }),
  /** The draft under way, its id, or `null`: at once and then on every change. */
  Rpc.make("WatchDrafts", { success: Schema.NullOr(Schema.String), stream: true }),
  /** The draft `id`, made from `document`; asked again, the one already there. One at a time. */
  Rpc.make("CreateDraft", {
    payload: { id: DraftId, document: Ontology },
    success: Schema.Struct({ id: DraftId, state: OntologyState }),
    error: Refused,
  }),
  /** The draft, at once and on every change (Claude writes in it); `Gone` last. */
  Rpc.make("WatchDraft", {
    payload: { id: Schema.String },
    success: OntologyDraft,
    error: Refused,
    stream: true,
  }),
  /** Writes `document` in the draft. `base` as in `SaveOntology`; `null` writes over it. */
  Rpc.make("WriteDraft", {
    payload: { id: Schema.String, document: Ontology, base: Schema.NullOr(Schema.String) },
    success: OntologyState,
    error: Refused,
  }),
  Rpc.make("DiscardDraft", { payload: { id: Schema.String }, error: Refused }),
  /** Opens a session of the author beside the editor of the draft: it writes its file. */
  Rpc.make("OpenAuthor", {
    payload: {
      draft: Schema.String,
      title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(120))),
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
  /** The suggestion is dealt with: I took it in the ontology, or I will not. */
  Rpc.make("DismissSuggestion", { payload: { id: Schema.String }, error: Refused }),

  // ——— Reading ———
  /** By meaning and by words, the best 50; without words, every thing of `type`, the latest first. */
  Rpc.make("ListThings", {
    payload: {
      words: Schema.String,
      type: Schema.NullOr(Schema.String),
      /** Only what contradicts something, or no longer fits; read without words only. */
      only: Schema.NullOr(Schema.Literals(["contradictions", "misfits"])),
      after: Schema.Number,
    },
    success: Schema.Struct({ ...Found.fields, total: Schema.Number }),
    error: Refused,
  }),
  /** A thing and what is around it, at once and on every change; `null` once it is gone. */
  Rpc.make("WatchThing", {
    payload: { id: Schema.String },
    success: Schema.NullOr(ThingPage),
    error: Refused,
    stream: true,
  }),
  /** What is `steps` away, for the graph. */
  Rpc.make("ListAround", {
    payload: { id: Schema.String, steps: Schema.Literals([1, 2]) },
    success: Graph,
    error: Refused,
  }),

  // ——— Writing, by me ———
  /** A new thing (`id` null) or one changed, mine from then on. Its id. */
  Rpc.make("SaveThing", {
    payload: { id: Schema.NullOr(Schema.String), thing: ThingInput },
    success: Schema.String,
    error: Refused,
  }),
  /** Removes a thing and its relations; `UndoBatch` brings them back. */
  Rpc.make("RemoveThing", { payload: { id: Schema.String }, error: Refused }),
  Rpc.make("SaveRelation", {
    payload: { name: Schema.String, from: EndInput, to: EndInput },
    success: Relation,
    error: Refused,
  }),
  Rpc.make("RemoveRelation", { payload: { id: Schema.String }, error: Refused }),
  /** Copies things of my tools in the base, related to nothing yet. How many were added. */
  Rpc.make("AddTargets", {
    payload: { refs: Schema.Array(TargetRef) },
    success: Schema.Number,
    error: Refused,
  }),
  /** Undoes one write, or every write that came from a session. */
  Rpc.make("UndoBatch", {
    payload: Schema.TaggedUnion({
      Batch: { id: Schema.String },
      Session: { session: Schema.String },
    }),
    success: Undone,
    error: Refused,
  }),

  // ——— The agent ———
  /** Takes an item out of the inbox: the agent will not read it. */
  Rpc.make("SkipItem", { payload: { id: Schema.String }, error: Refused }),
  /** How the base is fed by itself; `null`: no longer. It asks me before each start until I let it start alone. */
  Rpc.make("SaveFeeding", { payload: { feeding: Schema.NullOr(Feeding) }, error: Refused }),
) {}
