import { Context, type Effect, type Schema, type Scope } from "effect"
import type {
  InputSpec,
  OperationPreview,
  Refused,
  RunResult,
  Session,
  Subject,
  TargetRef,
  Text,
  Trust,
  Value,
} from "../contracts/index.ts"
import type { DeclaredToolRef } from "../plugin/index.ts"
import type { OperationFailed } from "./OperationFailed.ts"

/** An action a tool launches for the session that calls it (`SessionCall.launch`). */
export interface ToolLaunch {
  /**
   * The action: of a kind this plugin registers, or one it depends on or uses does (its manifest's
   * `dependencies` and `uses`). Any other is refused.
   */
  readonly subject: Subject
  /** What it works on; without one, the session's workspace for an action on a workspace. */
  readonly target?: TargetRef
  /**
   * Its inputs, by name; a `{ target }` one may be a reference or a URL. Those of a session that
   * read outside text are outside text.
   */
  readonly inputs?: Readonly<Record<string, Value>>
  /**
   * The seconds it may take, in the queue included: 300 without it, 3,600 at most. The time it
   * waits for the person is not counted, up to an hour.
   */
  readonly timeoutSeconds?: number
}

/** The end of a run a tool launched, as its handler reads it. */
export interface ToolRun {
  /** Its id: its page is `/runs/<id>`. */
  readonly run: string
  /**
   * `stopped`: the person stopped it, or it went past its time (`error` says which). `interrupted`:
   * Daive stopped meanwhile, or the person paused it.
   */
  readonly status: "succeeded" | "failed" | "stopped" | "interrupted"
  /** Its declared outputs, by name. */
  readonly outputs: Readonly<Record<string, Value>>
  /** What it says of its work, when it says something. */
  readonly result: RunResult | null
  /** Why it did not succeed, in English. */
  readonly error: string | null
  /** The end of its log, already shown under the call in the conversation. */
  readonly log: string
  /** It read text written outside: the session is already marked. */
  readonly readOutside: boolean
  /**
   * What the handler gives the model of it: its status, its outputs (left out, `cut`, when they
   * are too long to read), its result and its error; fenced as data when it read outside text.
   */
  readonly forModel: Readonly<Record<string, unknown>>
}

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
  /**
   * Launches an action for this session and waits for its end: given to the tools a plugin
   * registers, never to the core's own. A run like any other, with its page, its log and its
   * cards: a step of the run the session works for while that one lives, else a run launched from
   * the session. It may do no more than the session: nobody behind the session, nobody behind the
   * run; a dry run's session gives a dry run. It counts in the queue, and in what the session may
   * start. It approves nothing: what asks the person still asks, on a card shown under the call.
   *
   * It is stopped when the call ends without it: its time passed, the turn was stopped. Fails with
   * why, in English, when it cannot be launched; one that failed is an end like another.
   */
  readonly launch?: (launch: ToolLaunch) => Effect.Effect<ToolRun, { readonly message: string }>
  /** Claude Code's id for this call; absent for a nested one. */
  readonly toolUse?: string
  /** The person said yes to this very call on its card: what its handler reads before it acts. */
  readonly asked?: boolean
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
   * field of its settings) through a secret card: the person types it on the vault's own
   * page, then allows the call ("Later" denies it). The value never reaches the model,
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
   * Whether this call asks (default: every call), judged when it is made. A tool that reads a
   * database may ask before it executes a plan or reads more than one batch, and not for a plain
   * read. A tool that `writes` asks at every call: its `when` is not read. Failing turns the call
   * down with its reason, which the model reads.
   */
  readonly when?: (args: A, call: C) => Effect.Effect<boolean, OperationFailed>
  /**
   * What a yes here allows acts outside, for a tool that does not `write` because most of its
   * calls stay on this machine: a call `when` keeps is held in a dry run and refused in a session
   * nobody is behind, as a write is.
   */
  readonly acts?: boolean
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

/**
 * A tool the person made with a plugin (a file of theirs), as opposed to one its handle declares:
 * what the model reads of it. Its full name is under the plugin's (`toolNameOf`): the tool
 * `disk_usage` of `mcp-tools` is `mcp__daive__mcp_tools_disk_usage`.
 */
export interface MadeTool {
  /**
   * Lower case, digits and underscores, starting with a letter, 40 characters at most; neither a
   * name of the plugin's handle nor one it registered already.
   */
  readonly name: string
  /** What the model reads to decide when to call it, as the person wrote it. */
  readonly description: string
  /**
   * What a call takes, as the inputs of an action: the model sees each with its type, its choices,
   * whether it must give it, and its `help` (else its `label`) with its default. An input with a
   * default may be left out: the call's arguments then have none.
   */
  readonly inputs: ReadonlyArray<InputSpec>
}

/** The arguments of a call of a tool the person made: the inputs the model gave, by name. */
export type MadeToolArgs = Readonly<Record<string, Value>>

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
     * Gives sessions the tool `made` the person made, done as `behaviour` says, until the scope
     * closes: to change one, close the scope it was registered in, then register it again. A
     * session already open has it as it is now with its next process; a call of one that is gone
     * is refused. The same guards as any other tool: one that `writes` without `confirm` is a bug
     * of the plugin. `Refused`, with why for the person, when its name is not one or is taken, or
     * when two of its inputs have the same name: a file of theirs never fails the plugin's load.
     */
    readonly registerMade: (
      made: MadeTool,
      behaviour: ToolBehaviour<MadeToolArgs>,
    ) => Effect.Effect<void, Refused, Scope.Scope>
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
