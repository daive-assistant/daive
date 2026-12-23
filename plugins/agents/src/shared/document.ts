import {
  Binding,
  ButtonFile,
  Checks,
  Effects,
  Effort,
  InputSpec,
  OutputSpec,
  type PermissionMode,
  PlacementRule,
  TEXT_OUTPUT,
  textOutputSpec,
  WorkspaceHint,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

/**
 * How much an agent may do without asking, in plain words ("Ask me" by default). It maps to
 * Claude Code's permission mode (`modeOf`). A run an automation launched alone never gets more
 * than the person's default mode, whatever the agent says: the launcher decides that, not the file.
 */
export const Autonomy = Schema.Literals(["ask", "auto", "plan"])
export type Autonomy = typeof Autonomy.Type

/** The autonomy of a new agent: the person is asked. */
export const DEFAULT_AUTONOMY: Autonomy = "ask"

/** Claude Code's permission mode for an autonomy. */
export const modeOf = (autonomy: Autonomy): PermissionMode =>
  autonomy === "ask" ? "default" : autonomy === "auto" ? "auto" : "plan"

/** What an answer of the agent may not exceed. Cost is shown, never limited. */
export const AgentLimits = Schema.Struct({
  /** Turns of one answer before Claude Code stops (the session's `maxTurns`). */
  turns: Schema.optionalKey(Schema.Number),
})
export type AgentLimits = typeof AgentLimits.Type

/** Bounds of `limits.turns`, as a session's `maxTurns` takes them. */
export const TURNS = { min: 1, max: 500 } as const

/** The models a person picks from; absent means Claude Code's own default. */
export const MODELS = ["opus", "sonnet", "haiku"] as const

/**
 * How an agent's output is made and shown: its declared fields, or one Markdown text (`text`).
 * The core's `OutputForm` knows a third form drawn by a plugin's presenter; an agent file does not
 * take it.
 */
export const AgentOutputForm = Schema.Union([
  Schema.Struct({ form: Schema.Literal("fields") }),
  Schema.Struct({ form: Schema.Literal("text") }),
]).pipe(Schema.toTaggedUnion("form"))
export type AgentOutputForm = typeof AgentOutputForm.Type

/** At most 8 subscriptions per agent; what Claude reads of one, 2,000 characters at most. */
export const SUBSCRIPTION_LIMITS = { perAgent: 8, say: 2_000 } as const

/**
 * What the agent listens to while one of its sessions is active: an event about one of its
 * targets becomes a letter for Claude. Whether an offer starts without asking is mine, kept by
 * Daive on my machine, never in the file.
 */
export const Subscription = Schema.Struct({
  /** The whole name of an event about a kind it is bound to: `gitlab.merge_request.conflicts`. */
  on: Schema.String,
  /** A filter on its choice, number and boolean fields, in the grammar of the kind (`eventGrammar`). */
  where: Schema.optionalKey(Schema.String),
  /** What Claude reads, with `{{ target }}`, `{{ at }}` and `{{ <field> }}` of the event. */
  say: Schema.String,
  /** The name of one of my agents Claude may run as a subagent for it. */
  offer: Schema.optionalKey(Schema.String),
})
export type Subscription = typeof Subscription.Type

/** The version of the agent files this plugin reads and writes. */
export const DOCUMENT_VERSION = 1

/**
 * One agent, as it is kept in the project, in git: `<project>/agents/<name>.json`. It maps one to
 * one to an action definition of the kind `agent`; instructions, model, effort, autonomy, limits
 * and tools stay in the plugin.
 *
 * The schema decodes what a person may have written by hand and left wrong (a name with capitals,
 * an empty label): `agentIssues` says what is wrong, by field, rather than the file failing whole.
 */
export const AgentDocument = Schema.Struct({
  version: Schema.Literal(DOCUMENT_VERSION),
  /** Its key: the file's name, the run's subject. Lower case, digits and `-`. */
  name: Schema.String,
  /** Its name for people, as they wrote it. */
  label: Schema.String,
  /** What it does, in one sentence. */
  description: Schema.String,
  /** Its next-step button: a shorter label, an icon, a color; its label and ▶ without one. */
  button: Schema.optionalKey(ButtonFile),
  /** What Claude reads, with `{{ input }}` placeholders. */
  instructions: Schema.String,
  /** `opus`, `sonnet`; Claude Code's default without one. */
  model: Schema.optionalKey(Schema.String),
  effort: Schema.optionalKey(Effort),
  /** "Ask me" without one. */
  autonomy: Schema.optionalKey(Autonomy),
  limits: Schema.optionalKey(AgentLimits),
  inputs: Schema.Array(InputSpec),
  /** The fields of its declared result: what its output holds. */
  outputs: Schema.optionalKey(Schema.Array(OutputSpec)),
  /** How its output shows (fields or a text); none: no output beyond the verdict. */
  output: Schema.optionalKey(AgentOutputForm),
  /** The kinds of target it plugs onto; none: launched on a workspace. */
  bindings: Schema.Array(Binding),
  /** The only workspaces it works in, as each machine finds them; every one without it. */
  workspaces: Schema.optionalKey(Schema.Array(WorkspaceHint)),
  /** `false`: its targets do not offer it in their menus; it is launched from anywhere else. */
  inMenus: Schema.optionalKey(Schema.Boolean),
  /** `Here` without one. */
  placement: Schema.optionalKey(PlacementRule),
  /** `local` without one. */
  effects: Schema.optionalKey(Effects),
  /**
   * Operations of target kinds it uses (`gitlab.read_merge_request`), and tools plugins offer to
   * actions: their session tools are given to its sessions.
   */
  tools: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * The commands Daive runs in its folder once it ended well, in my shell: they decide whether it
   * succeeded (`core.checks`). Written by the editor's « Checks », or by hand.
   */
  checks: Schema.optionalKey(Checks),
  /** The template it was made from, if any. */
  template: Schema.optionalKey(Schema.String),
  /** What it listens to while one of its sessions is active; none without it. */
  subscriptions: Schema.optionalKey(Schema.Array(Subscription)),
})
export type AgentDocument = typeof AgentDocument.Type

const decodeDocument = Schema.decodeUnknownResult(AgentDocument)

/** The document of an agent file's JSON, as read. A file of another version does not decode. */
export const decodeDocumentJson = (json: unknown) => decodeDocument(json)

const encodeDocument = Schema.encodeSync(AgentDocument)

/**
 * The text of an agent file: its document as JSON, two spaces, a final new line, always in the
 * version this plugin writes.
 */
export const textOf = (document: AgentDocument): string =>
  `${JSON.stringify(encodeDocument({ ...document, version: DOCUMENT_VERSION }), null, 2)}\n`

/** The default effects of an agent: it changes files here. */
export const DEFAULT_EFFECTS: Effects = "local"

/** A new agent, empty: the editor's starting point without a template. */
export const emptyDocument = (): AgentDocument => ({
  version: DOCUMENT_VERSION,
  name: "",
  label: "",
  description: "",
  instructions: "",
  autonomy: DEFAULT_AUTONOMY,
  inputs: [],
  bindings: [],
})

/** Lower case, digits and `-`, starting with a letter or a digit (an action's name). */
export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

/**
 * The key a label gives: accents dropped, lower case, words joined by `-`, at most 64 characters.
 * "Fix the CI" gives `fix-the-ci`.
 */
export const nameOf = (label: string): string =>
  label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "")

/**
 * The outputs of `document`: its own, and for a text form the one `text` field when it does not
 * hold it (an agent whose form was set without its field).
 */
export const outputsOf = (document: AgentDocument): ReadonlyArray<OutputSpec> => {
  const outputs = document.outputs ?? []
  return document.output?.form === "text" && !outputs.some((one) => one.name === TEXT_OUTPUT)
    ? [textOutputSpec()]
    : outputs
}
