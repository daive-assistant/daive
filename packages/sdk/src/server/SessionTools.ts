import { Context, type Effect, type Schema, type Scope } from "effect"
import type { OperationPreview, Session, Text, Trust } from "../contracts/index.ts"
import type { DeclaredToolRef } from "../plugin/index.ts"
import type { OperationFailed } from "./OperationFailed.ts"

/** A call from a session of Daive: the session that called. */
export interface SessionCall {
  readonly caller: "Session"
  readonly session: Session
  /**
   * What this call returns was written outside, though the tool's `trust` is not (a target of a
   * team where outsiders write): marks the session `readOutside`.
   */
  readonly markOutside?: Effect.Effect<void>
  /**
   * Calls the tool `name` (as `toolNameOf` writes it) that Daive gives this session, as part of
   * this call, through its own guard: its `refuse`, its confirmation asked in this session as if
   * Claude had called it, outside text marking the session. The inner call is `nested`.
   */
  readonly callTool?: (
    name: string,
    args: Readonly<Record<string, unknown>>,
  ) => Effect.Effect<unknown, { readonly message: string }>
  /**
   * This call was made by another call of the session (`callTool`): what it answers is data for
   * that call, not text for the model.
   */
  readonly nested?: boolean
  /**
   * Adds `text` to this call's log, shown when its line in the conversation is unfolded, with its
   * duration. Kept in memory only, as the traces are; scrub it first.
   */
  readonly log?: (text: string) => Effect.Effect<void>
  /** Claude Code's id for this call; absent for a nested one. */
  readonly toolUse?: string
}

/** What a tool's handler knows of its call. */
export type ToolCall = SessionCall

/** What a tool does, beside what the model reads of it: its handler and its guards, for the input `A`. */
export interface ToolBehaviour<A> {
  /**
   * Whether every session gets it. Without it, only a session whose `SessionSpec.tools` names it
   * does, e.g. the sessions the plugin itself opens.
   */
  readonly everywhere?: boolean
  /**
   * It acts toward the outside: it declares `confirm`, and every call asks the person, whatever its
   * `when` says (a plugin that registers one without `confirm` does not load). In a session nobody
   * is behind (`Grant.behind`), every call is refused before any card.
   */
  readonly writes?: boolean
  /** Who wrote what it returns; `outside` marks the session `readOutside`. Default `own`. */
  readonly trust?: Trust
  /**
   * Its words for the reader ("Submits a finding"): the line of its calls in a conversation, in
   * place of its raw name, and its name in lists. A web `toolCards` label wins over it.
   */
  readonly label?: Text
  /**
   * An action may name it (what an agent lets Claude call): the catalog lists it as
   * `<plugin>.<name>` with its label.
   */
  readonly offered?: boolean
  /**
   * Checked before anything else, its confirmation included: an English reason refuses the call
   * (the model reads it), `null` lets it go on. The core's operation tools refuse a write in a run
   * nobody launched.
   */
  readonly refuse?: (call: ToolCall) => Effect.Effect<string | null>
  /**
   * Every call asks the person first, with this preview, as the confirm card: never "always
   * allowed", never auto-allowed by the session's mode.
   */
  readonly confirm?: ConfirmOf<A, SessionCall>
  /**
   * The call asks the person for the secret it names (`owner`, a plugin's id; `name`, a secret
   * field of its settings) through a secret card: the person types it, the card writes it to the
   * vault itself, then allows the call ("Later" denies it). The value never reaches the model,
   * the tool's arguments, the answer or the transcript: the handler reads whether it is set now.
   * Failing gives the model its reason, as a preview does.
   */
  readonly secret?: (
    args: A,
    call: SessionCall,
  ) => Effect.Effect<{ readonly owner: string; readonly name: string }, OperationFailed>
  /**
   * Answers a call: the model reads the JSON of what it returns, or the message it failed with,
   * from which it can fix its call.
   */
  readonly handler: (
    args: A,
    call: SessionCall,
  ) => Effect.Effect<unknown, { readonly message: string }>
}

/** Its confirmation, given the input `A` and the call `C` it can read. */
export interface ConfirmOf<A, C> {
  /**
   * Whether this call asks (default: every call). A tool that reads a database may ask before it
   * executes a plan or reads more than one batch, and not for a plain read. A tool that `writes`
   * asks at every call: its `when` is not read.
   */
  readonly when?: (args: A) => boolean
  readonly preview: (args: A, call: C) => Effect.Effect<OperationPreview, OperationFailed>
  readonly allow?: Text
  readonly deny?: Text
}

/**
 * A tool given to the sessions of Claude Code, as the core's registry holds it: the model sees it
 * as `mcp__daive__<plugin>_<name>`, with `description` and the JSON Schema of `parameters`. A
 * plugin declares its tools in its handle and registers each by reference (`SessionTools`).
 */
export interface SessionTool<Fields extends Schema.Struct.Fields = Schema.Struct.Fields>
  extends ToolBehaviour<Schema.Struct.Type<Fields>> {
  /** Lower case, digits and underscores; unique within the plugin. */
  readonly name: string
  /** What the model reads to decide when to call it, in English. */
  readonly description: string
  readonly parameters: Schema.Struct<Fields>
}

/** `tool`, checked: its handler takes what its `parameters` decode. */
export const sessionTool = <const Fields extends Schema.Struct.Fields>(
  tool: SessionTool<Fields>,
): SessionTool<Fields> => tool

/** The tool `tool` of a handle, done as `behaviour` says: what the core's registry holds. */
export const sessionToolOf = <P>(
  tool: DeclaredToolRef<P>,
  behaviour: ToolBehaviour<NoInfer<P>>,
  // biome-ignore lint/suspicious/noExplicitAny: a registry of tools of any parameters
): SessionTool<any> => ({
  // biome-ignore lint/suspicious/noExplicitAny: its input is what its parameters decode
  ...(behaviour as ToolBehaviour<any>),
  name: tool.name,
  description: tool.description,
  parameters: tool.parameters,
})

export { toolNameOf } from "../plugin/index.ts"

/** The tools plugins give the sessions. */
export class SessionTools extends Context.Service<
  SessionTools,
  {
    /**
     * Gives sessions the tool `tool` of the plugin's handle (`Plugin.tools.greet`), done as
     * `behaviour` says, until the scope closes, i.e. until the plugin is unloaded. A session
     * already open gets it with its next process. A tool of another plugin's handle, or one that
     * `writes` without `confirm`, fails the plugin's load.
     */
    readonly register: <P>(
      tool: DeclaredToolRef<P>,
      behaviour: ToolBehaviour<NoInfer<P>>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * The names of every tool given to sessions now, as `toolNameOf` writes them
     * (`hello_greet`); the model sees each behind `mcp__daive__`.
     */
    readonly names: Effect.Effect<ReadonlyArray<string>>
  }
>()("@daive/sdk/server/SessionTools") {}

/**
 * Rules a plugin adds to every session Daive opens: Claude Code permission rules, spelled as its
 * `disallowedTools` takes them (`Edit(//<absolute folder>/**)`, the `//` of an absolute path).
 * Checked with Claude Code 2.1.334: a rule with a path refuses Claude Code's own tools on it
 * (`Read`, and `Edit` for every tool that edits) and the commands its Bash recognises (`cat`, a
 * redirection, `grep -r` on the folder), in every permission mode, even when the person would
 * allow the call; not a script, nor `grep -r` on a parent folder.
 */
export class SessionRules extends Context.Service<
  SessionRules,
  {
    /**
     * Adds what `rules` gives to every process of a session Daive opens, until the scope closes,
     * i.e. until the plugin is unloaded. `rules` runs each time a process opens, so that what it
     * reads (a setting, a folder) reaches the next one; a process already open keeps its rules,
     * as it keeps its tools. A defect of `rules` is logged and adds nothing.
     */
    readonly register: (
      rules: Effect.Effect<ReadonlyArray<string>>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * Claude Code's own tools Daive does better: a call of one is refused, and Claude reads `say`.
     * `given`: the tools of Daive the session has (`core_sleep_until`). `null`: nothing to say
     * there, the call goes through. Read as each process opens, until the scope closes; the
     * core's own sentence on a tool comes first, the plugins' after it.
     */
    readonly redirect: (rule: RedirectRule) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@daive/sdk/server/SessionRules") {}

/** Claude Code's own tools a rule refuses, and what Claude reads instead (`SessionRules.redirect`). */
export interface RedirectRule {
  /** Claude Code's names of its tools (`CronCreate`). */
  readonly tools: ReadonlyArray<string>
  /** What Claude reads, in English, given the tools of Daive the session has; `null` lets it go. */
  readonly say: (given: ReadonlySet<string>) => string | null
}
