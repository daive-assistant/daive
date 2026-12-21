import { DraftId, DraftSummary, EventKind, Issue, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { AgentDocument } from "./document.ts"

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
