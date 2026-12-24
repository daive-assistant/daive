import { Context, type Effect, type Scope, type Stream } from "effect"
import type {
  ActionDef,
  CatalogSnapshot,
  Effort,
  FieldReadFailed,
  FieldType,
  FilterInfo,
  InputSpec,
  KindBinding,
  Link,
  LinkCertainty,
  LinkedEnd,
  OperationEffect,
  OperationPreview,
  OutputSpec,
  ResolvedInput,
  StageInfo,
  TargetGroup,
  TargetMissing,
  TargetRef,
  TargetSessionPolicy,
  TargetSnapshot,
  TargetSummary,
  TargetUnreachable,
  Text,
  Trust,
  Value,
  ViewInfo,
  Workspace,
  WorkspaceChoice,
} from "../contracts/index.ts"
import type { OperationFailed } from "./OperationFailed.ts"
import type { RunFailed, RunInterrupted, RunScope } from "./Runs.ts"
import type { Row, RowQuery } from "./Store.ts"

/** A field of a kind of target. `E` is the plugin's own entity. */
export interface TargetField<E> {
  readonly type: FieldType
  readonly label: Text
  /** In English, for editors, docs and models. */
  readonly description: string
  readonly trust: Trust
  /**
   * A lazy field: read only when a chosen action maps it, with a timeout of 15 s. Without `read`,
   * the field comes from `values` (or is `null`).
   */
  readonly read?: (entity: E) => Effect.Effect<Value, FieldReadFailed>
}

/** What every target says of itself; the built-in fields come from it. */
export interface TargetIdentity {
  /** Stable at the source: the row's id for a kind of the store. */
  readonly id: string
  readonly label: string
  readonly title: string
  readonly url: string | null
  /** Its page in Daive, or `null`. */
  readonly href: string | null
  /** The default name for sessions, worktrees and branches, from a key. */
  readonly name: string
}

/** The other end of a declared link: a ref, or a URL / reference that the owning kind's `parse` turns into one. */
export type LinkEnd = { readonly ref: TargetRef } | { readonly reference: string }

/** A link a kind declares from one of its entities (`TargetKind.links`). */
export interface LinkDecl {
  /**
   * `<plugin>.<name>`, its name in lower case letters, digits and `_` (`tracker.blocked_by`), or a
   * core relation (`CORE_RELATIONS`). Any other is dropped.
   */
  readonly relation: string
  readonly to: LinkEnd
  readonly certainty: LinkCertainty
}

/**
 * A kind of target a plugin brings. `E` is the plugin's own entity (e.g. its `MergeRequest`); the
 * core never reads it, only what these functions return.
 */
export interface TargetKind<E> {
  /**
   * Its name in the plugin (`merge_request`); the core says `<plugin>.<kind>` wherever it leaves
   * the plugin (a `TargetRef`, the snapshot), as it does for a kind of the plugin's store.
   */
  readonly kind: string
  /**
   * Its targets are rows of the plugin's store: the core publishes them itself from the rows of
   * `query`, each made an entity by `entityOf` (`null`: a row that is no target, left out). The
   * target's id is the row's, so that an event about the row and a launch on the target name one
   * thing. Without it, the plugin publishes its targets (`Catalog.publish`).
   */
  readonly store?: {
    readonly query: RowQuery
    readonly entityOf: (row: Row) => E | null
  }
  readonly label: Text
  readonly plural: Text
  /**
   * What a model calls a target of the kind, in English: `merge request`. A session launched on
   * one starts with "Work on merge request team/api!42.". Without one, the kind's name.
   */
  readonly modelName?: string
  /** Who writes this kind's titles: the trust of the built-in `title`. */
  readonly trust: Trust
  /** Its fields, in display order. None may be named like a built-in. */
  readonly fields: Readonly<Record<string, TargetField<E>>>
  /** Ordered, most urgent first. */
  readonly stages?: ReadonlyArray<StageInfo>
  readonly identify: (entity: E) => TargetIdentity
  /** The cheap fields: what a list already holds. Pure. */
  readonly values: (entity: E) => Readonly<Record<string, Value>>
  /**
   * The schema of the catalog that shapes its targets (`schemas.contact`), and what each holds by
   * field of it: a relation to that schema then points to them too, by the key and the label the
   * schema says. Pure.
   */
  readonly shaped?: {
    readonly schema: string
    readonly values: (entity: E) => Readonly<Record<string, Value>>
  }
  /** Its stages now, most urgent first. Pure. */
  readonly stagesOf?: (entity: E) => ReadonlyArray<string>
  /** The git branch it names, e.g. a merge request's source branch. Its presence makes `hasBranch`. */
  readonly branchOf?: (entity: E) => string | null
  /**
   * The ref of the workspace's remote its branch is fetched from (`refs/pull/7/head`), when that
   * branch is in another repository (a fork): `branchOf` then names the local branch it is kept in,
   * which nothing is pushed from. `null`: `branchOf` is a branch of the remote. Pure.
   */
  readonly branchRefOf?: (entity: E) => string | null
  /**
   * Reads it again by id, with a timeout of 15 s. A `TargetMissing` names it by its whole
   * reference (`entityRefOf(plugin, kind, id)`).
   */
  readonly resolve: (id: string) => Effect.Effect<E, TargetMissing | TargetUnreachable>
  /**
   * A reference or a URL as a target, or `null` when it is not one of its own. May read its source,
   * unless it is `guessed`: the end of a guessed link, which anybody may have written. Nothing is
   * read nor followed for one: only what the plugin holds already answers.
   */
  readonly parse?: (
    text: string,
    from?: { readonly guessed: boolean },
  ) => Effect.Effect<TargetRef | null, TargetUnreachable>
  /**
   * Where it runs. Pure. A `Found` answer is also a certain link `in` that workspace, indexed by
   * the core: the kind states its workspace rule once.
   */
  readonly workspaceFor: (entity: E, workspaces: ReadonlyArray<Workspace>) => WorkspaceChoice
  /** The links it knows to other targets, beyond the ones the core derives. Pure. */
  readonly links?: (entity: E) => ReadonlyArray<LinkDecl>
  /**
   * The ids of its targets a branch name mentions (an issue's key in `eng-31-fix-login`). The core
   * calls it on the branch of every published target that has one (a merge request's, a
   * worktree's) and indexes a `guessed` link `mentions` from that target to each. Pure: no read.
   */
  readonly mentions?: (branch: string) => ReadonlyArray<string>
  /** Asked after a run on these targets ended, so that their badges change at once. */
  readonly refresh?: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  /**
   * What a session the core's session action opens on one of them may use: the Daive tools it
   * gets (instead of every one), Claude Code's tools it must not use, the modes it is meant for.
   */
  readonly session?: TargetSessionPolicy
  /** Its fixed views. Rows are served by the plugin's own RPC as `ViewPage`s. */
  readonly views?: ReadonlyArray<ViewInfo>
  /**
   * The views the person added (`custom: true`), after the fixed ones: at once and then on every
   * change. An id taken by a fixed view is dropped. Each time it gives them, the views of the
   * targets published are read again (`viewsOf`): a kind gives them again when what they hold
   * changed, though no target did.
   */
  readonly addedViews?: Stream.Stream<ReadonlyArray<ViewInfo>>
  /**
   * The ids of the views it is in now, fixed and added: a binding's `recommendIn` reads them.
   * Pure, given the views of the moment.
   */
  readonly viewsOf?: (entity: E) => ReadonlyArray<string>
  /**
   * The filters the person made on the kind: at once and then on every change. The list frame
   * offers them over every view; a binding's `recommendWhen` names them. `filtersOf` is read
   * again each time it gives them.
   */
  readonly addedFilters?: Stream.Stream<ReadonlyArray<FilterInfo>>
  /**
   * The ids of the filters it passes now: the frame narrows by them, a binding's `recommendWhen`
   * reads them. Pure, given the filters of the moment.
   */
  readonly filtersOf?: (entity: E) => ReadonlyArray<string>
  /**
   * What its targets are gathered by (a project, a repository): a space of the Focus mode follows
   * one whole.
   */
  readonly groups?: {
    readonly label: Text
    readonly plural: Text
    /**
     * The groups there are, at once and then on every change; `of` is read again each time it
     * gives them.
     */
    readonly offered: Stream.Stream<ReadonlyArray<TargetGroup>>
    /** The ids of the groups it is in now. Pure. */
    readonly of: (entity: E) => ReadonlyArray<string>
  }
  /** Who has it, as its source names them: a merge request's author, an issue's assignee. Pure. */
  readonly whoOf?: (entity: E) => string | null
  /**
   * What the spaces follow of the kind now, called at once and on every change: the kind keeps
   * reading these groups whole, and these targets, whoever they belong to, and publishes them
   * among its targets. It publishes what `views` (its own, by id) list already; it is told of them
   * for what it says of their targets, their links for one. A target comes with the label I picked it by, when I named it myself: its
   * source may know it by that alone after a restart. Its links are read again after it.
   * Left out: a kind that publishes them all anyway.
   */
  readonly follow?: (asked: {
    readonly groups: ReadonlyArray<string>
    readonly views: ReadonlyArray<string>
    readonly targets: ReadonlyArray<{ readonly id: string; readonly label: string | null }>
  }) => Effect.Effect<void>
  /**
   * How it plugs into actions others define ("Start" is the core's `session:isolated` on an
   * issue, with its branch, base and stage). Wins over their `"*"`.
   */
  readonly bindings?: ReadonlyArray<KindBinding>
  /**
   * Whether this target's text was written by people outside (an issue of a team where they
   * write): its fields of trust `team`, title included, then read as `outside` (fenced, the plan's
   * `readsOutside`, the run marked), and so does what its operations return. Pure.
   */
  readonly outside?: (entity: E) => boolean
  /** Why some of its fields have their value (the base branch's reason). Pure. */
  readonly hints?: (entity: E) => Readonly<Record<string, Text>>
}

/** `kind`, checked. */
export const targetKind = <E>(kind: TargetKind<E>): TargetKind<E> => kind

/**
 * A read or a write a kind of target offers on its targets, declared once. Registered as an
 * operation (`Catalog.registerOperation`), the core derives its session tool (`operationToolName`
 * of its whole id); as a function (`Catalog.registerFunction`), a run's body calls it
 * (`RunScope.call`). One spec may be both.
 */
export interface OperationSpec<E> {
  /** Its name in the plugin (`post_review`); the core says `<plugin>.<id>` (`OperationInfo.id`). */
  readonly id: string
  /**
   * A target kind this plugin registered, by its name in the plugin: the one it works on, or, for
   * an operation that takes no target, the one it belongs to (what it creates).
   */
  readonly kind: string
  /**
   * It runs on no target, it makes one. `run` and `confirm.preview` get `null` for the entity
   * (type it `OperationSpec<null>`), its tool has no `target` parameter, its preview names none,
   * and `RunScope.call` names none. `kind` is still the kind it belongs to.
   */
  readonly targetless?: boolean
  readonly label: Text
  /** English: read by the models an operation is for, by the author of the code a function is for. */
  readonly description: string
  readonly inputs: ReadonlyArray<InputSpec>
  /**
   * Each with its `trust` (else the operation's). A `{ target }` output of a write names a target
   * it created, which the core links `produced` to the run it ran for (the one whose body called
   * it, or the run of the session that called its tool).
   */
  readonly outputs: ReadonlyArray<OutputSpec>
  readonly effect: OperationEffect
  /** Of the result. */
  readonly trust: Trust
  /**
   * Writes only. An operation's write always asks the person, at every call, whatever the
   * session's mode and whoever launched the run; a function's does unless it was approved
   * beforehand (`CallRequest.approved`). It asks on this preview of exactly what leaves, or,
   * without `confirm`, on the core's own (its label, its target, its inputs). What must hold before
   * anything is sent is checked by `run` too: an approved write shows no preview.
   */
  readonly confirm?: {
    readonly preview: (
      entity: E,
      input: Readonly<Record<string, Value>>,
    ) => Effect.Effect<OperationPreview, OperationFailed>
    /** Default "Send". */
    readonly allow?: Text
    /** Default "Cancel". */
    readonly deny?: Text
  }
  /**
   * Inputs checked against `inputs` first; outputs checked against `outputs` after (a wrong one
   * dies), `partial` ones too. 30 s timeout. In a run nobody is behind (`Run.grant.behind` is `nobody`), the
   * core never runs an operation's write, nor asks its preview; a function's waits for my yes.
   */
  readonly run: (
    entity: E,
    input: Readonly<Record<string, Value>>,
  ) => Effect.Effect<Readonly<Record<string, Value>>, OperationFailed>
}

/** `operation`, checked: an operation's spec, or a function's. */
export const operation = <E>(operation: OperationSpec<E>): OperationSpec<E> => operation

/**
 * How a definition shows to Claude Code as a subagent of a session: in English, for Claude Code.
 * The core adds what marks it as the person's own.
 */
export interface SubagentLook {
  /** Its name for people, as its author wrote it. */
  readonly label: string
  /** What it does, in one sentence: what Claude reads to choose it. */
  readonly description: string
  readonly model?: string
  readonly effort?: Effort
  /** Turns of one answer before Claude Code stops it. */
  readonly maxTurns?: number
}

/**
 * The definitions of a kind as subagents of a session: one of them works inside the session's
 * conversation, in its folder and with its rights, never as a run. The core chooses which by the
 * bindings, and reads the inputs on the session's target.
 */
export interface SubagentSide {
  /** `null`: not offered (a definition with problems, an input it cannot fill). From memory, no read. */
  readonly look: (def: ActionDef) => Effect.Effect<SubagentLook | null>
  /** What it is told when called: its instructions with `inputs`, read from its target now. */
  readonly brief: (
    def: ActionDef,
    inputs: ReadonlyArray<ResolvedInput>,
  ) => Effect.Effect<string, RunFailed>
}

/**
 * A kind of action a plugin brings (the core's own is `session`). It lists its definitions and
 * runs one launch of them. The core owns everything around: plan, confirm, start, the run record,
 * waits, notifications, stop. A plugin of targets registers none.
 */
export interface ActionKind {
  /**
   * Its name, global and with no prefix (`session`): one owner registers it, and registering a
   * name another holds dies.
   */
  readonly kind: string
  readonly label: Text
  /** Its name for many, for the filters; its label when left out. */
  readonly plural?: Text
  /**
   * Its runs lead to a page of Daive, which `start` gives with `RunScope.page`: the launch dialog
   * goes there once the run has it, not to the run.
   */
  readonly opensPage?: boolean
  /**
   * Each of its runs opens a session of Claude Code: while Claude's limit is reached, the queue
   * holds them (`Claims.claude`). A kind that may run without Claude (a script) leaves it out.
   */
  readonly alwaysOpensSession?: boolean
  /**
   * Its runs can be dry runs (`Grant.shadow`): its code honours `scope.run.grant.shadow`, so that
   * nothing it writes leaves but through Daive's doors (`RunScope.call`, the sessions' tools and
   * permissions), which hold it. A promise of its author, not a proof. Left out: a dry run of it
   * is refused, and "Dry run" is not offered.
   */
  readonly dryRuns?: true
  /**
   * Its runs can work in no workspace (`PlacementRule.NoWorkspace`): their folder is then an empty
   * one of the run's own. Left out: a definition that says so has an issue and does not launch.
   */
  readonly withoutWorkspace?: true
  /**
   * What its code does that a dry run does not hold (a script's own commands, files and network
   * calls: Daive only holds what passes through it), told before the launch (`before`) and on the
   * run's page (`after`). Left out: nothing to add to what every dry run says.
   */
  readonly dryRunNotice?: { readonly before: Text; readonly after: Text }
  /**
   * The page of Daive where I edit the definition `def` (its editor), or `null`: the catalog gives
   * it as `Launchable.editor` when it is a page of Daive.
   */
  readonly editorOf?: (def: ActionDef) => string | null
  /**
   * Its definitions as subagents of a session (`SubagentSide`): none without it (the scripts,
   * which stay runs).
   */
  readonly subagent?: SubagentSide
  /** Its definitions, at once and then on every change. */
  readonly definitions: Stream.Stream<ReadonlyArray<ActionDef>>
  /**
   * Definitions only I may launch, by hand, at once and then on every change: one I am still
   * writing, which I try. No menu, palette, automation nor list shows them
   * (`CatalogSnapshot.unlisted`): they are launched by their subject, from a page of the plugin
   * that opens the launch dialog on it, and a rule, a trigger or a step of another run is refused.
   * A run of one lives as any other, after its definition is gone too. A name `definitions` also
   * gives is the listed one.
   */
  readonly unlisted?: Stream.Stream<ReadonlyArray<ActionDef>>
  /**
   * Whether the definition `name` is not, now, as I approved it (a script whose folder changed
   * since): a launch I did not write myself (Claude's launch card) runs it without approving it,
   * and each of its writes asks me. The card of Claude's launch says so. Left out: a kind with
   * nothing to approve.
   */
  readonly unapproved?: (name: string) => Effect.Effect<boolean>
  /**
   * The body of a run: from `running` until the run ends. Success ends it `succeeded`; `RunFailed`
   * ends it `failed`; `RunInterrupted` ends it `interrupted` (it may be resumed). Stop interrupts
   * it, which closes its Scope. It runs in the core's fiber.
   */
  readonly start: (scope: RunScope) => Effect.Effect<void, RunFailed | RunInterrupted, Scope.Scope>
  /**
   * After a restart, for a run left `waiting`: follows it again. Without it, it becomes
   * `interrupted`; `RunInterrupted` says it cannot be followed any more, and why.
   */
  readonly reattach?: (
    scope: RunScope,
  ) => Effect.Effect<void, RunFailed | RunInterrupted, Scope.Scope>
  /**
   * The explicit Resume of an `interrupted` (or `failed`) run whose body had started; a run I
   * paused (`PauseRun`) too. Without it, Pause is not offered.
   */
  readonly resume?: (
    scope: RunScope,
  ) => Effect.Effect<void, RunFailed | RunInterrupted, Scope.Scope>
  /**
   * The body, in place of `start`, of a run that takes up the session of an ended run of the same
   * action (`ChildLaunch.continues`): `RunScope.openSession` gives that very session instead of a
   * new one (same id, conversation, folder, model and effort); the kind sends it `message` and
   * follows its answer to the same outputs, declared again. Without it, such a launch is refused.
   */
  readonly continue?: (
    scope: RunScope,
    message: string,
  ) => Effect.Effect<void, RunFailed | RunInterrupted, Scope.Scope>
  /**
   * Gives the work back once, when the run's checks failed (`ActionDef.checks`): sends `message`
   * (written by the core, what the failed commands printed fenced in it) to the run's session and
   * follows its answer, as `resume` does. The checks run again whatever it gives: `RunFailed` is
   * kept as why the repair did not finish, `RunInterrupted` interrupts the run. Never called twice
   * for a run. Without it, a failed check fails the run at once.
   */
  readonly repair?: (
    scope: RunScope,
    message: string,
  ) => Effect.Effect<void, RunFailed | RunInterrupted, Scope.Scope>
  /**
   * The path that runs when I abandon a run (`AbandonRun`, from `running`, `waiting`, `failed` or
   * `interrupted`; the core's Stop of a run of a kind that has it is an abandon too). The core
   * first stops the body and the live children, then calls it with a fresh `RunScope` while the
   * run is `running` and `abandoning`: it may launch children, run operations, confirm and wait.
   * When it ends, the run ends `cancelled`, whatever it did; its `RunFailed` is the run's `error`,
   * and the run is still `cancelled`. A second Stop or Abandon interrupts it and ends the run at
   * once. After a restart, a run that was abandoning ends `cancelled`: the path is never followed
   * again. Without it, Abandon is Stop.
   */
  readonly cancel?: (scope: RunScope) => Effect.Effect<void, RunFailed, Scope.Scope>
  /**
   * The run `runId` of this kind was purged (`Preferences.runs.keepDays` after its end): its
   * record, its log and its line are gone; the kind deletes what it kept of it. Called once per
   * purged run, never for one under way, waiting, interrupted or abandoning; at a purge after a
   * start, once the kind is registered again (within a minute). Its failure is logged and changes
   * nothing: the run is gone all the same.
   */
  readonly forget?: (runId: string) => Effect.Effect<void>
}

/**
 * The registry of target kinds, action kinds, operations and functions. A plugin's instance is
 * bound to its id: a target kind, an operation or a function is registered by its name in the
 * plugin and leaves it as `<plugin>.<name>`. A name that is not one, one registered twice, an
 * action kind another owner holds, a field named like a built-in, or an operation or a function on
 * a kind the plugin did not register dies with a message. Each registration lasts until the scope
 * closes.
 */
export class Catalog extends Context.Service<
  Catalog,
  {
    // biome-ignore lint/suspicious/noExplicitAny: a registry of kinds of any entity
    readonly registerTargetKind: (kind: TargetKind<any>) => Effect.Effect<void, never, Scope.Scope>
    readonly registerActionKind: (kind: ActionKind) => Effect.Effect<void, never, Scope.Scope>
    /** One typed declaration; the core derives its session tool. */
    readonly registerOperation: (
      // biome-ignore lint/suspicious/noExplicitAny: operations on entities of any kind
      operation: OperationSpec<any>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * The same declaration, for the code the person writes: a run's body calls it
     * (`RunScope.call`). It is never a session tool, never offered to an agent, never a button on
     * a target. It may have the name of an operation: what a plugin offers both ways is registered
     * twice, once each.
     */
    readonly registerFunction: (
      // biome-ignore lint/suspicious/noExplicitAny: functions on entities of any kind
      fn: OperationSpec<any>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * The targets of `kind` (its name in the plugin) this plugin holds now, replaced on every
     * emission, until the scope closes: for a kind with no `store`, whose targets the core cannot
     * read itself. The catalog snapshots them, indexes their links and serves workspace sections.
     */
    readonly publish: <E>(
      kind: string,
      entities: Stream.Stream<ReadonlyArray<E>>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** The snapshot of `entity` of a kind registered by this plugin (its name there), for its list RPCs. */
    readonly snapshot: (kind: string, entity: unknown) => Effect.Effect<TargetSnapshot>
    /**
     * The targets of `kind` (its whole name, `<plugin>.<kind>`, any plugin's) the catalog holds
     * now, in its plugin's order: what is published, never a read of the source. Empty for a kind
     * nobody registered.
     */
    readonly targets: (kind: string) => Effect.Effect<ReadonlyArray<TargetSnapshot>>
    /** Any target, read again through its kind. */
    readonly resolve: (
      ref: TargetRef,
    ) => Effect.Effect<TargetSnapshot, TargetMissing | TargetUnreachable>
    /**
     * Every kind's `parse` on `text`, for a declared URL and links named by reference. `kind`: what
     * a type wants (`{ target }`), a schema's name included; the item whose key or whose exact label
     * is `text` then answers when no kind reads it.
     */
    readonly parse: (text: string, kind?: string) => Effect.Effect<ReadonlyArray<TargetSummary>>
    /** The links of a target, both directions. */
    readonly links: (ref: TargetRef) => Effect.Effect<ReadonlyArray<Link>>
    /**
     * The other ends of the links of every target of `kind` (its whole name, any plugin's), by
     * target id, with their relation, certainty and traits: read from the link index and the
     * published targets only, never from a source (an end nobody publishes has no stages nor
     * traits). At once, then again after each change of the index, once it is quiet for 300 ms.
     */
    readonly linkedOf: (
      kind: string,
    ) => Stream.Stream<ReadonlyMap<string, ReadonlyArray<LinkedEnd>>>
    /**
     * The whole catalog, as the web reads it: target kinds with their fields and events, action
     * kinds, operations, functions, the plugins' stores and launchables with their issues. At once
     * and then on every change. A plugin of actions checks its definitions against it (a missing
     * kind, a wrong input type) and gives its author the palette.
     */
    readonly changes: Stream.Stream<CatalogSnapshot>
    /**
     * The field `field` of a target, read through its kind as the planner reads one: a lazy field
     * by its `read` (15 s), a cheap or built-in one from its snapshot.
     */
    readonly readField: (
      ref: TargetRef,
      field: string,
    ) => Effect.Effect<Value, FieldReadFailed | TargetMissing | TargetUnreachable>
  }
>()("@daive/sdk/server/Catalog") {}
