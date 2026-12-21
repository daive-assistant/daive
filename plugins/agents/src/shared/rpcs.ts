import { DraftId, DraftSummary, EventKind, Issue, LabelledRef, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { AgentDocument, Subscription } from "./document.ts"

/**
 * An agent as the plugin holds it: its file, and its document when the file decodes. A file that
 * does not decode is listed too, with why, so that a hand edit gone wrong shows where it is.
 */
export const AgentEntry = Schema.Struct({
  /** The file's name without `.json`: the agent's key. */
  name: Schema.String,
  /** `null` when the file is not an agent document (its issue says why). */
  document: Schema.NullOr(AgentDocument),
  /** `agentIssues` of the document, or the file's own problem. */
  issues: Schema.Array(Issue),
  /** The fingerprint of the file as read: a save names it as its `base`. */
  digest: Schema.String,
  /** The file on disk (`<project>/agents/<name>.json`), shown as "The file is the source of truth". */
  file: Schema.String,
  /** Epoch milliseconds of its last change on disk. */
  updatedAt: Schema.Number,
})
export type AgentEntry = typeof AgentEntry.Type

/**
 * A draft of a new agent as its editor follows it: its `agent.json` read as an entry (its `name`
 * is the document's, `""` before one), or gone: saved as `savedAs`, or thrown away.
 */
export const AgentDraftState = Schema.TaggedUnion({
  Draft: { id: Schema.String, entry: AgentEntry },
  Gone: { savedAs: Schema.NullOr(Schema.String) },
})
export type AgentDraftState = typeof AgentDraftState.Type

/**
 * One subscription replayed on the last 30 days of the journal against the runs of its agent
 * (`RehearseSubscription`): what it would have told Claude, and how often.
 */
export const Rehearsal = Schema.Struct({
  /** The runs of the agent whose sessions could listen in those days. */
  runs: Schema.Number,
  /** Of them, those an event reached. */
  across: Schema.Number,
  /** The events of its name; of them, those that passed its filter; of those, the ones that reached a run. */
  matched: Schema.Number,
  passed: Schema.Number,
  reached: Schema.Number,
  /** The newest that reached a run, at most 5: the very letter its session would have read. */
  hits: Schema.Array(
    Schema.Struct({
      at: Schema.Number,
      target: LabelledRef,
      run: Schema.String,
      letter: Schema.String,
    }),
  ),
  /** When none reached a run: the latest that passed, on any target, and its letter. */
  elsewhere: Schema.NullOr(
    Schema.Struct({ at: Schema.Number, target: LabelledRef, letter: Schema.String }),
  ),
  /** The journal held more of them than a page reads: counted on this many, the latest. */
  capped: Schema.NullOr(Schema.Number),
})
export type Rehearsal = typeof Rehearsal.Type

/** What the agents' pages ask the plugin's server side. */
export class AgentRpcs extends RpcGroup.make(
  /** Every agent, by name, at once and then on every change (a save, a file edited by hand). */
  Rpc.make("WatchAgents", { success: Schema.Array(AgentEntry), stream: true }),
  /**
   * Saves `document` as `<name>.json`. `previous` is the name it had (a rename removes the old
   * file); `base` the digest the editor read, refused when the file changed since. Refused with
   * its issues, by field, when the document has any.
   */
  Rpc.make("SaveAgent", {
    payload: {
      document: AgentDocument,
      previous: Schema.NullOr(Schema.String),
      base: Schema.NullOr(Schema.String),
    },
    success: AgentEntry,
    error: Refused,
  }),
  /** Removes the agent `name`: its file goes; its past runs stay. */
  Rpc.make("DeleteAgent", { payload: { name: Schema.String }, error: Refused }),
  /** My drafts of new agents, the latest change first, at once and on every change. */
  Rpc.make("WatchAgentDrafts", { success: Schema.Array(DraftSummary), stream: true }),
  /**
   * My first change of a new agent (empty, from a template, a copy), or my first message to Claude
   * about it: its draft on disk (`<data>/drafts/<id>/agent.json`), holding `document` (the web
   * makes it, and the `id`). Opening "New agent" calls nothing. Asked again with the same `id`, it
   * gives the draft already there, as it is. `origin` says what it was made from.
   */
  Rpc.make("CreateAgentDraft", {
    payload: {
      id: DraftId,
      document: AgentDocument,
      origin: Schema.NullOr(Schema.String),
    },
    success: Schema.Struct({ id: DraftId, entry: AgentEntry }),
    error: Refused,
  }),
  /** The draft `id`, at once and on every change (Claude writes in it); `Gone` last. */
  Rpc.make("WatchAgentDraft", {
    payload: { id: Schema.String },
    success: AgentDraftState,
    error: Refused,
    stream: true,
  }),
  /**
   * Writes `document` in the draft `id` (the editor's autosave). `base`: the digest of the file
   * the editor read, refused when it changed since; `null` writes over it ("Keep mine").
   */
  Rpc.make("WriteAgentDraft", {
    payload: { id: Schema.String, document: AgentDocument, base: Schema.NullOr(Schema.String) },
    success: AgentEntry,
    error: Refused,
  }),
  Rpc.make("DiscardAgentDraft", { payload: { id: Schema.String }, error: Refused }),
  /**
   * The first "Create the agent": saves `document` as `<name>.json` in my agents (refused with its
   * issues as `SaveAgent` is), the draft goes, and its author's sessions follow the agent.
   */
  Rpc.make("PromoteAgentDraft", {
    payload: { id: Schema.String, document: AgentDocument },
    success: AgentEntry,
    error: Refused,
  }),
  /**
   * Opens a session of the author docked beside the editor ("Claude"), tied to what it shows: the
   * draft `draft`, or the agent `agent`; it writes in that file itself. Without either, the author
   * that reads my agents and proposes one as a card.
   */
  /**
   * The kinds of event about the kinds of target `kinds` (`*`: any kind of target), as the plugins
   * declare them now: what a subscription of an agent bound to them may listen to.
   */
  Rpc.make("ListSubscribableEvents", {
    payload: { kinds: Schema.Array(Schema.String) },
    success: Schema.Array(EventKind),
  }),
  /**
   * The last 30 days of the journal replayed against the runs of `agent` for `subscription`, as
   * the editor holds it (saved or not): `Runs.list` and `Events.view`. Refused when its event is
   * one no plugin declares.
   */
  Rpc.make("RehearseSubscription", {
    payload: { agent: Schema.String, subscription: Subscription },
    success: Rehearsal,
    error: Refused,
  }),
  Rpc.make("OpenAuthor", {
    payload: {
      agent: Schema.NullOr(Schema.String),
      draft: Schema.optionalKey(Schema.String),
      /**
       * The session's name, in the person's words, as the web says it: a name the person reads in
       * the sidebar and the bar, never the key `author`.
       */
      title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(120))),
      /**
       * A new conversation. Without it, the latest author session still open about the same agent
       * is taken up again, so that a new tab or browser does not pile up sessions.
       */
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
) {}
