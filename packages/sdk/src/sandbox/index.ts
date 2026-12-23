/**
 * What a plugin's sandbox entry (`src/sandbox/index.ts`) is written against: its fake remote, its
 * seeds, its cues and its scripted Claude Code conversations. Only the sandbox loads it; nothing
 * here runs in the real Daive. The sandbox implements the services.
 */

import {
  Context,
  type Duration,
  type Effect,
  type FileSystem,
  type Layer,
  type Path,
  type Schema,
  type SubscriptionRef,
} from "effect"
import type { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import {
  type EntityRef,
  type FakeWrite,
  FIND_ACTIONS_TOOL_NAME,
  type FindActionsParameters,
  LAUNCH_TOOL_NAME,
  type LaunchParameters,
  LIST_SECRETS_TOOL_NAME,
  type ListSecretsParameters,
  READ_WITH_SECRET_TOOL_NAME,
  type ReadWithSecretParameters,
  type Run,
  SLEEP_TOOL_NAME,
  type SleepUntilParameters,
  type TargetRef,
  type Text,
  type Value,
  type Workspace,
  WRITE_WITH_SECRET_TOOL_NAME,
  type WriteWithSecretParameters,
} from "../contracts/index.ts"
import type { AnyPluginHandle, SecretRef, SettingsOf, ToolRef } from "../plugin/index.ts"

/**
 * What a plugin's fake world holds, kept under `<home>/fakes/<plugin>/` so that it survives a
 * restart of the sandbox on its home.
 */
export class FakeStore extends Context.Service<
  FakeStore,
  {
    /**
     * The value `key` (a short name: lower case, digits, `-` and `_`), kept in
     * `<home>/fakes/<plugin>/<key>.json` on every change; `initial()` the first time. One key holds
     * one value, of the schema it was first asked with. `writes` is the sandbox's own
     * (`FakeWrites`): asking for it dies.
     */
    readonly ref: <A, I>(
      key: string,
      schema: Schema.Codec<A, I>,
      initial: () => A,
    ) => Effect.Effect<SubscriptionRef.SubscriptionRef<A>>
  }
>()("@daive/sdk/sandbox/FakeStore") {}

/**
 * Every write a plugin's fake remote took, recorded so that the Devtools list it
 * (`ListFakeWrites`): kept in `<home>/fakes/<plugin>/writes.json`, the latest 1,000 of each
 * plugin. A fake records the writes it took (they changed its world), never one it refused.
 */
export class FakeWrites extends Context.Service<
  FakeWrites,
  {
    /**
     * Records a write of this plugin: `kind`, what it is (`discussion.create`); `entity`, the row
     * of the plugin's store it is about; `body`, what the plugin sent (plain JSON), never a
     * secret. Stamped with the plugin and the time.
     */
    readonly record: (write: {
      readonly kind: string
      readonly entity?: EntityRef
      readonly body: unknown
    }) => Effect.Effect<void>
    /** The writes of this plugin, the latest first. */
    readonly list: Effect.Effect<ReadonlyArray<FakeWrite>>
  }
>()("@daive/sdk/sandbox/FakeWrites") {}

/**
 * The connections a plugin's fake remote holds open: what its channel (`Store.channel`) is tried on.
 * The fake keeps two routes: one that checks the plugin's token and gives an address with a `ticket`,
 * and one that answers with `accept`. Kept while the sandbox runs, and cut with the rest when its
 * remote is made unreachable.
 *
 * A cue that has the service say something changes the fake world, then calls `push`; it does not
 * read the sources again itself, which is what the channel is there for.
 */
export class FakePush extends Context.Service<
  FakePush,
  {
    /** A ticket that opens one connection, once: to give in an address, as `?ticket=…`. */
    readonly ticket: Effect.Effect<string>
    /**
     * Opens the WebSocket the request asks for, says `hello` to it first (`open`: how many are open,
     * it included) and answers once it closed. Refused (401) without a ticket that was given.
     */
    readonly accept: (options: {
      readonly hello: (open: number) => unknown
    }) => Effect.Effect<
      HttpServerResponse.HttpServerResponse,
      never,
      HttpServerRequest.HttpServerRequest
    >
    /**
     * Says `message` (sent as JSON) to one of the open connections, each in its turn, as a service
     * that shares its signals between them; `false` when none is open.
     */
    readonly push: (message: unknown) => Effect.Effect<boolean>
    /** What the plugin said on its connections (what it acknowledged), the first first. */
    readonly received: Effect.Effect<ReadonlyArray<unknown>>
    /** How many connections are open. */
    readonly open: Effect.Effect<number>
    /** Cuts every connection, without a word. */
    readonly drop: Effect.Effect<void>
  }
>()("@daive/sdk/sandbox/FakePush") {}

/** What a cue may ask of the sandbox itself. */
export class SandboxControl extends Context.Service<
  SandboxControl,
  {
    /**
     * Reads the data sources of the plugin `owner` now (every plugin's without it), so that what a
     * cue changed in a fake world shows at once; answers once those reads ended.
     */
    readonly refreshSources: (owner?: string) => Effect.Effect<void>
    /**
     * The `HOME` of every process the sandbox starts, Claude Code's included: its Claude folder is
     * `<userHome>/.claude`. Under the sandbox's own home, never the person's.
     */
    readonly userHome: string
    /**
     * The next session opened plays the scripted conversation `conversation`, as the Devtools ask
     * it (`PlayConversation`); with `action`, the next session opened for that action only
     * (`agent:review`), the others playing as they would. Dies for a conversation it lacks.
     */
    readonly playConversation: (
      conversation: string,
      options?: { readonly action?: string },
    ) => Effect.Effect<void>
    /**
     * Moves the sandbox's clock on by `by` (never back; kept with its home), then Daive's clock
     * looks: what was due by then rings, late as after a sleep of the machine, and whatever is
     * recorded from then on is dated that much later. Dies for what is not a duration.
     */
    readonly advanceClock: (by: Duration.Input) => Effect.Effect<void>
    /**
     * Launches the action `action` (`agent:review`) on `targets`, as I would from its dialog: planned
     * on the server, then queued as any launch of mine; gives its run's id. What its session plays
     * is chosen before, by `playConversation(conversation, { action })`. Tried again while the
     * catalog does not offer it yet or its targets are not read yet, 30 s at most; dies for a plan
     * that still has needs.
     */
    readonly launch: (request: SandboxLaunch) => Effect.Effect<string>
    /**
     * Waits for the run `run` to end (`isEnded`: succeeded, cancelled or failed), then gives it as
     * it ended: what a cue that launched it waits on before it gives its hand back. One that is
     * `interrupted` is not ended: it waits for Resume. Dies for a run the sandbox does not have.
     */
    readonly ended: (run: string) => Effect.Effect<Run>
    /**
     * Releases the oldest scripted session that waits for the cue `cue` (`step.waitCue`), the
     * others waiting on; `Happen` releases them all. `false` when none waits.
     */
    readonly releaseOne: (cue: string) => Effect.Effect<boolean>
    /**
     * Claude's limit as the scripted Claude Code reports it: reached until `resetsAt`, or as it
     * moves by itself (never past 99 %) with `null`. Read again at once: while it is reached, the
     * queue holds the runs that open a session.
     */
    readonly setQuota: (resetsAt: number | null) => Effect.Effect<void>
    /**
     * Writes finished runs of the past, each launched by me and succeeded, on no target, in the
     * first workspace: what gives an action its typical duration, so that the queue's times are
     * steady. In order, one ending a minute before the next, the last a minute ago; they tell
     * nothing (no notice is left).
     */
    readonly addPastRuns: (runs: ReadonlyArray<PastRun>) => Effect.Effect<void>
  }
>()("@daive/sdk/sandbox/SandboxControl") {}

/** What `SandboxControl.launch` launches. */
export interface SandboxLaunch {
  /** The action, by `subjectKey`: `agent:review`. */
  readonly action: string
  /** What it runs on; the plan gives each its role. */
  readonly targets?: ReadonlyArray<TargetRef>
  /** What I would type in its dialog. */
  readonly inputs?: Readonly<Record<string, Value>>
  /** The workspace I would pick, when the plan asks. */
  readonly workspace?: string
  /**
   * Held in « Up next » until then (`RunStart.NotBefore`, a time of the sandbox's clock), its
   * reason `Later`: written so, the queue never starts it before.
   */
  readonly notBefore?: number
}

/** A finished run of the past (`SandboxControl.addPastRuns`). */
export interface PastRun {
  /** Its action, by `subjectKey`: `agent:review`. */
  readonly action: string
  /** How long it took, in milliseconds. */
  readonly tookMs: number
}

/** What a plugin's fake remote, seeds and cues are given. */
export type SandboxEnv =
  | FakeStore
  | FakeWrites
  | FakePush
  | SandboxControl
  | FileSystem.FileSystem
  | Path.Path

/**
 * A real git repository the seed creates under `<home>/repos/<folder>`, with a bare remote under
 * `<home>/remotes/<group>/<name>.git` (so that its remote path reads `<group>/<name>`).
 */
export interface RepoSpec {
  readonly name: string
  /** The group of its remote: `team` when absent. */
  readonly group?: string
  /** Its folder: `name` when absent. Another one when two groups have a repository of that name. */
  readonly folder?: string
  /** The message of its first commit, which holds `files`: `Initial commit` when absent. */
  readonly message?: string
  readonly files: Readonly<Record<string, string>>
  /** Each cut from that first commit, its files written over main's, then committed. */
  readonly branches?: ReadonlyArray<{
    readonly name: string
    readonly files: Readonly<Record<string, string>>
    readonly pushed: boolean
    /**
     * The ref it is pushed to rather than a branch of its name (`refs/pull/45/head`, as a forge
     * keeps the branch of a fork): the repository then has no branch of its own for it.
     */
    readonly ref?: string
    /** Its commit's message: `Work on <name>` when absent. */
    readonly message?: string
  }>
  /**
   * Commits made on main once the branches were cut, in order, each its files written over main's:
   * what makes a branch conflict with main for real. Pushed with main.
   */
  readonly later?: ReadonlyArray<{
    readonly message: string
    readonly files: Readonly<Record<string, string>>
  }>
}

/**
 * The values a seed may save of the settings of the plugin `H`: some of them, by name, each of its
 * type; any value when the plugin is not known.
 */
export type SeedSettings<H> = [H] extends [AnyPluginHandle]
  ? string extends H["id"]
    ? Readonly<Record<string, Schema.Json>>
    : Partial<SettingsOf<H>>
  : Readonly<Record<string, Schema.Json>>

/**
 * What a plugin's seed may do to the sandbox's home, once, at its first start. `H` is its handle:
 * the settings it saves are typed by it.
 */
export interface SeedContext<H = AnyPluginHandle> {
  readonly profile: "empty" | "ready"
  /**
   * The address of this plugin's fake remote (`http://127.0.0.1:<port>`), `null` when its entry
   * serves none: what its seed saves in its settings, so that the plugin reaches the fake and
   * never a real service.
   */
  readonly remoteUrl: string | null
  /**
   * The plugin's own data folder (`PluginContext.dataDirectory`), for what it keeps as files: its
   * samples, written there as the plugin would write them.
   */
  readonly dataDirectory: string
  /**
   * The plugin's folder for what the person writes with it (`PluginContext.authoredDirectory`),
   * under the sandbox's home: what its seed writes as the person would have (an agent). Not
   * created: the seed makes it when it writes there.
   */
  readonly authoredDirectory: string
  /**
   * The `HOME` of every process the sandbox starts, Claude Code's included: its Claude folder is
   * `<userHome>/.claude`. Under the sandbox's own home, never the person's.
   */
  readonly userHome: string
  readonly repos: { readonly create: (spec: RepoSpec) => Effect.Effect<string> }
  readonly workspaces: {
    readonly add: (input: {
      readonly path: string
      readonly name?: string
    }) => Effect.Effect<Workspace>
  }
  /**
   * Holds a session in the workspace `workspace`, or in a new worktree of it Daive owns with
   * `isolated`; gives its id. Without `firstMessage`, it never started (it awaits its first
   * message). With it, that message is sent once the session is held, and its first turn runs on
   * the sandbox's scripted Claude Code (`/conversation asks-permission` picks what it plays): what
   * it is left in (a request that waits for me) is kept as any session's, and a turn still under
   * way at the sandbox's next start comes back cut by the restart.
   */
  readonly sessions: {
    readonly create: (input: {
      readonly workspace: string
      readonly title: string
      readonly isolated?: boolean
      readonly firstMessage?: string
    }) => Effect.Effect<string>
  }
  readonly settings: {
    /** Saves `values` as the person would in Settings › Plugins (`{ url: seed.remoteUrl }`). */
    readonly save: (values: SeedSettings<H>) => Effect.Effect<void>
    /** Sets one of its secrets in the sandbox's vault (`Plugin.settings.token`). */
    readonly secret: (secret: SecretRef, value: string) => Effect.Effect<void>
  }
  /** What the person would do on the vault's page, on fakes: the sandbox's vault asks no passphrase. */
  readonly secrets: {
    /** Adds one of the person's own secrets, or changes it: its value, or where a bridge reads it. */
    readonly put: (secret: {
      readonly name: string
      readonly value: string | { readonly bridge: string; readonly reference: string }
      /** Origins it may go to, besides this machine's own. */
      readonly destinations?: ReadonlyArray<string>
      /** Claude may use it in a session. */
      readonly claude?: boolean
      /** Every use asks. */
      readonly ask?: boolean
    }) => Effect.Effect<void>
    /** Adds a bridge of one of this plugin's types (`infisical`), and gives its id. */
    readonly bridge: (bridge: {
      readonly type: string
      readonly label: string
      readonly settings: Readonly<Record<string, string>>
    }) => Effect.Effect<string>
  }
}

/**
 * Something that can happen in the sandbox (`Happen`): an effect on what the sandbox holds (its
 * files, a scripted conversation to play). A cue never reaches the plugin's own services; a
 * scripted session waiting on `step.waitCue` of the same name is released after it.
 */
export interface Cue<A = unknown> {
  /** e.g. `build-fails`. */
  readonly name: string
  readonly description: Text | string
  /**
   * Its arguments. An object of strings, numbers, booleans and literals gets a form in the
   * Devtools, one field per property; anything else is typed there as JSON.
   */
  readonly args?: Schema.Codec<A, unknown>
  /**
   * The pages of the plugin it concerns, as the plugin's own page paths (`/items`, `/item/*`, `/*`
   * for all): the Devtools show it first on them.
   */
  readonly routes?: ReadonlyArray<string>
  /**
   * What it does. `cue` is given second: where its plugin keeps its files. A cue that needs
   * neither takes `args` alone.
   */
  readonly run: (args: A, cue: CueContext) => Effect.Effect<void, unknown, SandboxEnv>
}

/**
 * The folders of the plugin a cue belongs to, the very paths `SeedContext` gives its seed: what a
 * cue that imitates a colleague's `git pull` writes in (a file the person writes with the plugin).
 */
export interface CueContext {
  /**
   * The plugin's folder for what the person writes with it (`PluginContext.authoredDirectory`),
   * under the sandbox's home. Not created: the cue makes it when it writes there.
   */
  readonly authoredDirectory: string
  /** The plugin's own data folder (`PluginContext.dataDirectory`). */
  readonly dataDirectory: string
}

/** `cue`, checked. */
export const defineCue = <A>(cue: Cue<A>): Cue<A> => cue

/** A question of an `AskQuestion` step, as Claude Code's `AskUserQuestion` asks it. */
export interface ConversationQuestion {
  readonly question: string
  readonly header?: string
  readonly options: ReadonlyArray<{ readonly label: string; readonly description?: string }>
  readonly multiSelect?: boolean
}

/** One step of a scripted Claude Code answer. */
export type Step =
  /** Streamed as drafts, then a block. */
  | { readonly _tag: "Say"; readonly text: string }
  | { readonly _tag: "Think"; readonly text: string }
  | {
      readonly _tag: "Tool"
      readonly tool: string
      readonly input: unknown
      readonly result: unknown
      readonly isError?: boolean
    }
  /**
   * Calls a tool Daive gave the session, for real; `{answers}` in its input's strings is the
   * person's answers so far. In any step, `{remote:<plugin>}` is the address of that plugin's fake
   * remote (`SeedContext.remoteUrl`).
   */
  | { readonly _tag: "CallDaive"; readonly tool: string; readonly input: unknown }
  | {
      readonly _tag: "AskPermission"
      readonly tool: string
      readonly input: unknown
      readonly allowed: ReadonlyArray<Step>
      readonly denied: ReadonlyArray<Step>
    }
  /** `{answers}` in later text is replaced by the person's answers. */
  | {
      readonly _tag: "AskQuestion"
      readonly questions: ReadonlyArray<ConversationQuestion>
      readonly then: ReadonlyArray<Step>
    }
  | {
      readonly _tag: "ProposePlan"
      readonly plan: string
      readonly approved: ReadonlyArray<Step>
      readonly keepPlanning: ReadonlyArray<Step>
    }
  | {
      readonly _tag: "Todos"
      readonly items: ReadonlyArray<{
        readonly content: string
        readonly status: "pending" | "in_progress" | "completed"
      }>
    }
  | {
      readonly _tag: "Subagent"
      readonly description: string
      readonly steps: ReadonlyArray<Step>
    }
  /** Real, under the session's cwd. */
  | { readonly _tag: "WriteFile"; readonly path: string; readonly content: string }
  /**
   * Real, under the session's cwd: `old` (the first place it appears) is replaced by `new` in
   * `file`, then an `Edit` card tells it. An `old` the file does not hold is an error result.
   */
  | {
      readonly _tag: "EditFile"
      readonly file: string
      readonly old: string
      readonly new: string
    }
  /** Real, through the core's git runner. */
  | { readonly _tag: "Git"; readonly args: ReadonlyArray<string> }
  /** Structured output (an agent's verdict). */
  | { readonly _tag: "Result"; readonly value: unknown }
  | { readonly _tag: "Quota"; readonly resetsInMs: number }
  | { readonly _tag: "Fail"; readonly message: string }
  /** Holds until `Happen(cue)`. */
  | { readonly _tag: "WaitCue"; readonly cue: string }
  /**
   * Runs a command in the background until `Happen(cue)`, and the turn goes on. Once it ends,
   * Claude Code answers by itself, without a message: a turn of its own that plays `then`.
   */
  | {
      readonly _tag: "Background"
      readonly command: string
      readonly cue: string
      readonly then: ReadonlyArray<Step>
    }
  /**
   * A task of Claude Code (a subagent, a command, a monitor, a workflow): its call, then its steps,
   * played in the process beside the turn. In the background (the default, as a subagent of Claude
   * Code), its call answers at once and the turn goes on; in the foreground, the turn waits for its
   * end, or for it to be sent to the background. A `Say` of its steps goes to its thread only; a
   * `task` among them is its child.
   */
  | {
      readonly _tag: "Task"
      readonly kind: ScriptedTaskKind
      /** What it is shown as (an agent's description, a command's). */
      readonly label: string
      /** The command of a shell or a monitor, the type of an agent (`general-purpose`). */
      readonly detail?: string
      readonly background?: boolean
      /** Claude Code's `task_type` as it is, to play one Daive does not know. */
      readonly type?: string
      /**
       * An agent: the key of one of my actions it calls as a subagent (`@agent-<key>`), through
       * Daive's gate, as Claude Code's hook would. Its thread starts with the task Daive gave it.
       */
      readonly agent?: string
      /** An agent: what Claude asks it, its call's `prompt`; its label when absent. */
      readonly prompt?: string
      /** It names a parent nobody saw start. */
      readonly orphan?: boolean
      readonly steps?: ReadonlyArray<Step>
      /** How it ends once its steps are played: `done` when absent; `silent`, without a word. */
      readonly end?: { readonly state: ScriptedTaskEnd; readonly summary?: string }
      /** What Claude answers by itself, a turn of its own, once it ended in the background. */
      readonly then?: ReadonlyArray<Step>
    }
  /** In a task: what it did so far. */
  | {
      readonly _tag: "Progress"
      readonly tokens: number
      readonly tools: number
      readonly lastTool?: string
      readonly summary?: string
    }
  /** In an agent: its call to the API fails and is tried again. */
  | {
      readonly _tag: "RetryAgent"
      readonly attempt: number
      readonly of: number
      readonly status?: number
    }
  /** In a shell or a monitor: what it prints. */
  | { readonly _tag: "Output"; readonly text: string }
  /** In a task of the foreground: it goes on in the background, as if I sent it there. */
  | { readonly _tag: "ToBackground" }
  /** Waits `ms`, on the clock of the sandbox (a test's moves it). */
  | { readonly _tag: "Wait"; readonly ms: number }
  /** Claude Code makes room in the conversation: `before` tokens become `after`. */
  | {
      readonly _tag: "Compact"
      readonly before: number
      readonly after: number
      /** Who asked for it; Daive is not told. */
      readonly trigger?: "manual" | "auto"
    }
  /** A call to the API fails, and is tried again in `inMs`. */
  | {
      readonly _tag: "Retry"
      readonly attempt: number
      readonly of: number
      readonly inMs: number
      readonly status?: number
    }

/** What a scripted task is: the kinds of a session's tasks. */
export type ScriptedTaskKind = "agent" | "shell" | "workflow" | "monitor" | "other"

/** How a scripted task ends: `silent`, without a word from Claude Code. */
export type ScriptedTaskEnd = "done" | "failed" | "stopped" | "silent"

/** A scripted Claude Code: turn n answers message n; beyond, the last turn again. */
export interface ScriptedConversation {
  readonly id: string
  /**
   * Chosen for runs of this action ref (`agent:fix-ci`), for a session whose first message starts
   * with `/<command>` (a skill: `write-a-skill`), or for a session a plugin opened with this
   * origin (`SessionSpec.origin`, its plugin and kind), which sends its first message itself.
   *
   * `firstMessage` is a prefix of the session's first message, as the plugin sent it (the text
   * inside the envelope of a labelled message): it breaks the tie between conversations of one
   * action, whose sessions all have the same action and the core's origin. A conversation with it
   * is played only by a session of its action (or origin) whose first message starts with it; the
   * conversation of the action without one is what every other session plays. A conversation a
   * cue chose (`playConversation`) still wins.
   */
  readonly plays?: {
    readonly action?: string
    readonly command?: string
    readonly firstMessage?: string
    readonly origin?: { readonly plugin: string; readonly kind: string }
  }
  readonly turns: ReadonlyArray<ReadonlyArray<Step>>
}

/** A conversation named `id`. */
export const conversation = (
  id: string,
  definition: Omit<ScriptedConversation, "id">,
): ScriptedConversation => ({
  id,
  ...definition,
})

type StepOf<T extends Step["_tag"]> = Extract<Step, { readonly _tag: T }>

/**
 * What a scripted step waits for: a cue (`defineCue`), or anything named as one (the core's own
 * conversations, which have no plugin).
 */
export interface CueRef {
  readonly name: string
}

/** What `step.background` runs: its command, until the cue `cue`, then `then`. */
export interface BackgroundStep {
  readonly command: string
  readonly cue: CueRef
  readonly then: ReadonlyArray<Step>
}

/**
 * `step.background({ command, cue, then })`: a command in the background until a cue. `step.background()`,
 * in a task of the foreground: it goes on in the background.
 */
function background(): Step
function background(background: BackgroundStep): Step
function background(background?: BackgroundStep): Step {
  return background === undefined
    ? { _tag: "ToBackground" }
    : {
        _tag: "Background",
        command: background.command,
        cue: background.cue.name,
        // biome-ignore lint/suspicious/noThenProperty: the scripted step names what follows it `then`
        then: background.then,
      }
}

/**
 * The core's own tools, as a scripted conversation calls them (`step.callDaive`): `sleepUntil`,
 * Claude's sleep (`core_sleep_until`); `findActions`, the list of my actions (`core_find_actions`);
 * `launch`, a launch drafted for my card (`core_launch`); `listSecrets`, `readWithSecret` and
 * `writeWithSecret`, the requests that use a secret of mine by its name.
 */
export const coreTools: {
  readonly sleepUntil: ToolRef<SleepUntilParameters>
  readonly findActions: ToolRef<FindActionsParameters>
  readonly launch: ToolRef<LaunchParameters>
  readonly listSecrets: ToolRef<ListSecretsParameters>
  readonly readWithSecret: ToolRef<ReadWithSecretParameters>
  readonly writeWithSecret: ToolRef<WriteWithSecretParameters>
} = {
  sleepUntil: { _tag: "ToolRef", fullName: SLEEP_TOOL_NAME },
  findActions: { _tag: "ToolRef", fullName: FIND_ACTIONS_TOOL_NAME },
  launch: { _tag: "ToolRef", fullName: LAUNCH_TOOL_NAME },
  listSecrets: { _tag: "ToolRef", fullName: LIST_SECRETS_TOOL_NAME },
  readWithSecret: { _tag: "ToolRef", fullName: READ_WITH_SECRET_TOOL_NAME },
  writeWithSecret: { _tag: "ToolRef", fullName: WRITE_WITH_SECRET_TOOL_NAME },
}

/** Builds a step without its `_tag`: `step.say("Done.")`. */
export const step = {
  say: (text: string): Step => ({ _tag: "Say", text }),
  think: (text: string): Step => ({ _tag: "Think", text }),
  tool: (tool: Omit<StepOf<"Tool">, "_tag">): Step => ({ _tag: "Tool", ...tool }),
  /**
   * Calls a tool Daive gives the session, with `input`: a plugin's by its handle
   * (`Plugin.tools.greet`), or one of the core's (`coreTools.launch`).
   */
  callDaive: <P>(tool: ToolRef<P>, input: NoInfer<P>): Step => ({
    _tag: "CallDaive",
    tool: tool.fullName,
    input,
  }),
  askPermission: (ask: Omit<StepOf<"AskPermission">, "_tag">): Step => ({
    _tag: "AskPermission",
    ...ask,
  }),
  askQuestion: (
    questions: ReadonlyArray<ConversationQuestion>,
    then: ReadonlyArray<Step>,
  ): Step => ({
    _tag: "AskQuestion",
    questions,
    then,
  }),
  proposePlan: (plan: Omit<StepOf<"ProposePlan">, "_tag">): Step => ({
    _tag: "ProposePlan",
    ...plan,
  }),
  todos: (items: StepOf<"Todos">["items"]): Step => ({ _tag: "Todos", items }),
  subagent: (description: string, steps: ReadonlyArray<Step>): Step => ({
    _tag: "Subagent",
    description,
    steps,
  }),
  writeFile: (path: string, content: string): Step => ({ _tag: "WriteFile", path, content }),
  /** Replaces `old` by `new` in `file`, on the disk, as an `Edit` of Claude Code. */
  edit: (edit: { readonly file: string; readonly old: string; readonly new: string }): Step => ({
    _tag: "EditFile",
    file: edit.file,
    old: edit.old,
    new: edit.new,
  }),
  git: (args: ReadonlyArray<string>): Step => ({ _tag: "Git", args }),
  result: (value: unknown): Step => ({ _tag: "Result", value }),
  quota: (resetsInMs: number): Step => ({ _tag: "Quota", resetsInMs }),
  fail: (message: string): Step => ({ _tag: "Fail", message }),
  /** Holds until the cue `cue` happens (one of the plugin's `cues`). */
  waitCue: (cue: CueRef): Step => ({ _tag: "WaitCue", cue: cue.name }),
  background,
  task: (task: Omit<StepOf<"Task">, "_tag">): Step => ({ _tag: "Task", ...task }),
  progress: (progress: Omit<StepOf<"Progress">, "_tag">): Step => ({
    _tag: "Progress",
    ...progress,
  }),
  retryAgent: (retry: Omit<StepOf<"RetryAgent">, "_tag">): Step => ({
    _tag: "RetryAgent",
    ...retry,
  }),
  output: (text: string): Step => ({ _tag: "Output", text }),
  wait: (ms: number): Step => ({ _tag: "Wait", ms }),
  compact: (compact: Omit<StepOf<"Compact">, "_tag">): Step => ({ _tag: "Compact", ...compact }),
  retry: (retry: Omit<StepOf<"Retry">, "_tag">): Step => ({ _tag: "Retry", ...retry }),
} as const

/** What a plugin's sandbox entry holds, beside its id. Everything is optional. */
export interface SandboxEntry<H = AnyPluginHandle> {
  /**
   * Its fake remote: a real HTTP server speaking the subset of the service its client uses, served
   * by the sandbox on `127.0.0.1`, on a port of its own (`SeedContext.remoteUrl`). Its routes see
   * the fake world through `FakeStore`; the Devtools can slow it down or make it fail.
   */
  readonly remote?: {
    readonly routes: Layer.Layer<never, never, HttpRouter.HttpRouter | SandboxEnv>
  }
  readonly seed?: (seed: SeedContext<H>) => Effect.Effect<void, unknown, SandboxEnv>
  // biome-ignore lint/suspicious/noExplicitAny: cues of any arguments
  readonly cues?: ReadonlyArray<Cue<any>>
  readonly conversations?: ReadonlyArray<ScriptedConversation>
  /**
   * Its fake programs: each put in the sandbox's `<home>/bin` under its `name` and run by the
   * running node, so that a process the plugin starts through `ChildEnv` finds it by name on its
   * isolated `PATH`, in a temporary home only. Its `program` is a file of the plugin, named by
   * `sourceFile`: Node alone, in its `src/runtime/`.
   */
  readonly clis?: ReadonlyArray<SandboxCli>
}

/** A fake program of a sandbox entry (`SandboxEntry.clis`). */
export interface SandboxCli {
  /** The name a child finds it by on its `PATH`: a plain file name, never `node`, `git` or `claude`. */
  readonly name: string
  /** The file node runs: an absolute path or a `file:` URL (`sourceFile`). */
  readonly program: string
}

/**
 * The `file:` URL of the file `name` of the plugin (a path from `module`, without its extension),
 * from the `import.meta.url` of the module that names it, under that module's own extension: `.ts`
 * in a checkout, where Node strips the types; `.js` in a published package, where the build
 * mirrors `src` into `dist`. `sourceFile(import.meta.url, "../runtime/fakes/code")`.
 */
export const sourceFile = (module: string, name: string): string => {
  const extension = /\.[cm]?[jt]s$/.exec(new URL(module).pathname)?.[0] ?? ".js"
  return new URL(`${name}${extension}`, module).href
}

/** A plugin's sandbox entry, its default export (`defineSandboxPlugin`). */
// biome-ignore lint/suspicious/noExplicitAny: the sandbox seeds any plugin
export interface SandboxPlugin extends SandboxEntry<any> {
  /** The id of its handle: the sandbox refuses to start when its manifest says another. */
  readonly id: string
}

/** The sandbox entry of the plugin `plugin` (its handle, `definePlugin`), checked. */
export const defineSandboxPlugin = <H extends AnyPluginHandle>(
  plugin: H,
  entry: SandboxEntry<H>,
): SandboxPlugin => ({ ...entry, id: plugin.id })
