import { Context, type Effect, Schema, type Stream } from "effect"
import type {
  AskAnswer,
  AskForm,
  Behind,
  CheckRound,
  Checks,
  LabelledRef,
  LaunchRefused,
  OperationPreview,
  Refused,
  ResolvedInput,
  Run,
  RunFilter,
  RunLimit,
  RunResult,
  RunStepHead,
  RunStepValues,
  RunSummary,
  SecretUse,
  SessionSpec,
  StepTooLarge,
  Subject,
  TargetRef,
  Trust,
  TrustedValue,
  Usage,
  Value,
} from "../contracts/index.ts"
import { Text } from "../contracts/index.ts"
import type { OperationFailed } from "./OperationFailed.ts"
import type { RunStores } from "./RunStores.ts"
import type { OwnSession } from "./Sessions.ts"

/**
 * A session opened for a run. The core sets the rest itself, so that no kind can forget it: `cwd`
 * (the placement), `run`, `action`, `origin`, `workspace` and `worktree`; `readOutside`,
 * `grant` and `silent`, from the run and who launched it; and what a parent gives its
 * child's sessions (`ChildLaunch.sessions`). `permissionMode` is what the kind asks for: a run
 * nobody is behind (a plugin's trigger, a rule that fired alone, a step of either) gets my default
 * mode at most. A session the body opens through `Sessions` instead gets the same bounds.
 */
export type RunSessionSpec = Omit<
  SessionSpec,
  | "cwd"
  | "run"
  | "action"
  | "origin"
  | "workspace"
  | "worktree"
  | "readOutside"
  | "grant"
  | "silent"
>

/** Ends a run `failed`, with why. */
export class RunFailed extends Schema.TaggedError<RunFailed>()("RunFailed", { message: Text }) {}

/**
 * Ends a run `interrupted`, with why: it can no longer be followed (a `reattach` that finds what it
 * waited on gone) but may be resumed or stopped.
 */
export class RunInterrupted extends Schema.TaggedError<RunInterrupted>()("RunInterrupted", {
  message: Text,
}) {}

/**
 * I answered "Cancel" to a write's confirmation (`RunScope.call`): nothing left. A kind maps
 * it to its `cancelled` exit.
 */
export class OperationCancelled extends Schema.TaggedError<OperationCancelled>()(
  "OperationCancelled",
  { message: Text },
) {}

/** A function a body calls (`RunScope.call`). */
export interface CallRequest {
  /** Its whole id, `<plugin>.<name>`, as in `CatalogSnapshot.functions`: any plugin's. */
  readonly function: string
  /**
   * The target it works on, of the function's kind. Left out: the run's one target of that kind;
   * always left out for a function that takes none.
   */
  readonly target?: TargetRef
  /** By name: checked against the function's `inputs` (a missing required one fails the call). */
  readonly inputs: Readonly<Record<string, Value>>
  /**
   * The person approved this write beforehand, for this very action: it leaves without asking. Only
   * the action kind can say so, of what the person saw and approved with the action (the writes a
   * script they approved declares), never because the body's code, a target or a model asks for
   * it. The core does not check it: it trusts the kind with it, and writes in the run's log that
   * the write was approved beforehand. Nothing on a read.
   */
  readonly approved?: boolean
  /**
   * Run for a write once I said yes (at once, when the kind says it was approved beforehand) and
   * its line is in the run's log (`[daive] write <function> on <target>: …`), just before the
   * write leaves: a kind that must know a write may have left before it does (a step journal's
   * `sending`) says so here. It is not run when I say no, when the line could not be logged, or
   * in a dry run, where nothing leaves; a read ignores it. It cannot fail: a failure of its own is
   * for it to handle.
   */
  readonly leaving?: Effect.Effect<void>
}

/** What a function gave a body: each output with its trust, and the preview I confirmed. */
export interface Called {
  /** By name; each one's trust is its `OutputSpec.trust`, else the function's. `{}` when held. */
  readonly outputs: Readonly<Record<string, { readonly value: Value; readonly trust: Trust }>>
  /**
   * What I said yes to, as it was shown; `null` when nothing was asked (a read, an approved write).
   * In a dry run, the card a live run would have shown for the write it held.
   */
  readonly preview: OperationPreview | null
  /**
   * It left. `false`: a write a dry run held (`run.grant.shadow`), never sent, its `outputs` `{}`;
   * the body goes on as if it was sent.
   */
  readonly sent: boolean
}

/** A request that names secrets of mine in its headers (`RunScope.fetch`). */
export interface SecretFetch {
  /**
   * The code that asks: who it is, its fingerprint, the secrets it declares and the writes it
   * would make without asking me. The kind answers for it, never the body's code.
   */
  readonly use: SecretUse
  /** Every write asks me, even one I approved: the code is a trial of what I approved. */
  readonly everyWriteAsks?: boolean
  readonly method: string
  readonly url: string
  /** `Authorization: Bearer {{ACME_TOKEN}}`: the vault puts the value in, Daive never has it. */
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array | null
}

/** An event of mine a body records (`RunScope.record`). */
export interface EventRecord {
  /** `build_finished`, or its whole name, `custom.build_finished`. */
  readonly name: string
  /** Its data, by the names of its fields. */
  readonly inputs: Readonly<Record<string, Value>>
  /**
   * A name of the kind's own for this occurrence (`step:notify`): recorded once per run for it,
   * even when a body replayed after a restart asks again. Without it, each call records one.
   */
  readonly once?: string
  /** Who wrote the inputs, when the kind knows better than the run: the lowest of both is kept. */
  readonly trust?: Trust
  /** The body is only tried (a script's test): the event is checked, and none is recorded. */
  readonly checkOnly?: true
}

/** What the service answered, without the value of any secret. */
export interface SecretFetched {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array
  /** It left. `false`: a write a dry run held; its answer is an empty 204. */
  readonly sent: boolean
}

/** A confirmation of a kind's own write toward the outside (`RunScope.confirm`). */
export interface ConfirmRequest {
  readonly preview: OperationPreview
  /** Default "Send". */
  readonly allow?: Text
  /** Default "Cancel". */
  readonly deny?: Text
}

/** A wait the kind owns (`RunScope.wait`). */
export interface RunWait {
  /** Its id in the run: setting the same id again replaces it, keeping since when it waits. */
  readonly id: string
  readonly reason: Text
  /** Whether it asks something of me: only then does the run say it waits for me. */
  readonly forMe: boolean
  /** Epoch ms when it should end by itself (a delay); `null` or left out otherwise. */
  readonly until?: number | null
}

/** A run launched by a run's body (`RunScope.children.launch`): a step of it, no dialog. */
export interface ChildLaunch {
  /** The action it launches, by its kind and its name within it. */
  readonly subject: Subject
  /** Its targets besides the workspace, which is the parent's. `[]`: launched on that workspace. */
  readonly targets: ReadonlyArray<TargetRef>
  /** By name, as typed values carrying their trust. */
  readonly inputs: Readonly<Record<string, { readonly value: Value; readonly trust: Trust }>>
  /**
   * `parent`: in the parent's folder (`RunScope.cwd`), with no new checkout; `own`: where the
   * child's placement rule puts it. Never in a plugin's data.
   */
  readonly place: "parent" | "own"
  /** A name of the kind's own for this step (`review#1`): recorded as `LaunchedBy.Run { run, step }`. */
  readonly step: string
  /**
   * When this run already has a child of `step`, that child is given back (whatever its state)
   * and nothing is launched: there are never two, even when a restart came between the launch and
   * what the kind wrote of it. A kind that numbers its attempts names each one's `step` apart.
   */
  readonly once?: boolean
  /**
   * Given to every session the child opens through `RunScope.openSession`: `tools` (full names, as
   * `SessionSpec.tools` takes them: `toolNameOf(plugin, name)`) appended to the kind's own, and
   * `instructions` appended to its instructions.
   */
  readonly sessions?: { readonly tools: ReadonlyArray<string>; readonly instructions: string }
  /**
   * Takes up the session of the run `run` with `message` (written by the kind, what others wrote
   * already fenced in it; `outside`: it holds text of the outside) instead of opening one: a run
   * of its own, with its cost and its outputs, of the same action, whose kind can
   * (`ActionKind.continue`). `inputs`, `targets` and `place` are then those of `run`, whatever is
   * given. Refused when `run` did not succeed, opened no session, is neither a child of the same
   * parent nor a run I am behind, or when another run under way holds its session.
   */
  readonly continues?: {
    readonly run: string
    readonly message: string
    readonly outside?: boolean
  }
}

/** The children of a run: launched by its body, followed, stopped and resumed by it. */
export interface RunChildren {
  /**
   * Plans it without a dialog (the parent's launch was the person's confirmation) and launches it
   * with `LaunchedBy.Run`. A plan with needs fails with them (`LaunchRefused`), and so does one past
   * what the tree may start (its `Grant`: launches in a row, runs in all). It starts marked
   * `readOutside` when the parent is, with the parent's grant narrowed (`narrow`): never more.
   * With `ChildLaunch.once`, a child of the same `step` already there is given back instead,
   * before any plan, so that a body replayed after a restart finds its child, never a second.
   */
  readonly launch: (child: ChildLaunch) => Effect.Effect<Run, LaunchRefused>
  /** The child, live: at once, then on every change; ends after it ended (`isEnded`). Empty for a run that is not its child. */
  readonly follow: (id: string) => Stream.Stream<Run>
  readonly stop: (id: string) => Effect.Effect<void, Refused>
  readonly resume: (id: string) => Effect.Effect<void, Refused>
  /** The tail of its log, at most `last` characters. */
  readonly log: (id: string, last: number) => Effect.Effect<string>
}

/**
 * Who is behind a run (`Behind` of its `Grant`), as the core gives it to its body:
 * - `me`: I launched it, or released its firing, or it is a step of such a run.
 * - `rule`: a rule fired alone, with no go-ahead of mine, or it is a step of such a run.
 * - `nobody`: a plugin's trigger, or a step of its run; and whatever run a plugin's Resume
 *   (`Runs.resume`) enters again, mine too.
 */
export type RunBehind = Behind

/**
 * The step journal of a run (`runs/<run>.steps.jsonl`): what a kind that works in steps keeps of
 * each, read again after a restart, shown in the tree of the work (`step:<run>/<key>`, or the
 * title of the child run a step names) and served by `WatchRunSteps` and `ReadRunStep`. Every line
 * is scrubbed of the vault's values. A journal the core cannot read (a line of a version it does
 * not know) fails the run, with why, before its body is entered.
 */
export interface RunStepJournal {
  /** Every head of this run, by key, the last written of each. */
  readonly all: Effect.Effect<ReadonlyMap<string, RunStepHead>>
  /**
   * Writes the head of a step (by its `key`): on disk when it returns, forced to the disk when
   * its state is `sending` (its loss would send twice). A head over 4 KiB dies: a bug of the kind.
   */
  readonly put: (head: RunStepHead) => Effect.Effect<void>
  /**
   * Its values of one side, once as it begins (`inputs`) and once as it ends (`outputs`): over
   * 256 KiB a line, or 32 MiB for the run's values in all, they fail with `StepTooLarge`.
   */
  readonly values: (
    key: string,
    side: "inputs" | "outputs",
    values: Readonly<Record<string, TrustedValue>>,
  ) => Effect.Effect<void, StepTooLarge>
  /** The values of the step `key`, the last written of each side; `{}` when none. */
  readonly read: (key: string) => Effect.Effect<RunStepValues>
  /** The heads of another run of mine (one I am behind); refused for any other. */
  readonly of: (run: string) => Effect.Effect<ReadonlyMap<string, RunStepHead>, Refused>
  /**
   * The values of the step `key` of another run of mine, the last written of each side (`{}`
   * when none), with their trust as written; refused as `of` is.
   */
  readonly valuesOf: (run: string, key: string) => Effect.Effect<RunStepValues, Refused>
}

/** What the core gives an action kind for one run. Every call is recorded on the run at once. */
export interface RunScope {
  /** The run as it is now (status `running`). */
  readonly run: Run
  /**
   * Who is behind it (`RunBehind`): its grant's (`run.grant.behind`), except when a plugin's Resume
   * entered the body, which is `nobody`. A kind never reads `launchedBy` itself; the rest of what
   * the run may do is `run.grant`.
   */
  readonly behind: RunBehind
  /** By name, with their trust: give them to `renderTemplate`. */
  readonly inputs: ReadonlyArray<ResolvedInput>
  /** The folder of its placement, made real. */
  readonly cwd: string
  /** Opens a session linked to this run, in its folder: the kind's own (`OwnSession`). */
  readonly openSession: (spec: RunSessionSpec) => Effect.Effect<OwnSession, Refused>
  /** Sets the declared output `name`; checked against its `OutputSpec` (a wrong one dies: a bug of the kind). */
  readonly output: (name: string, value: Value) => Effect.Effect<void>
  readonly result: (result: RunResult) => Effect.Effect<void>
  /** Puts the run in "waiting for me" until the person writes in `session`. */
  readonly waitForReply: (session: string, reason: Text) => Effect.Effect<void>
  /**
   * Sets (or replaces, by id) a wait of the kind: the run is `waiting` while it has one, and
   * "waiting for me" when one is `forMe`. It stays until `unwait` (or the run ends).
   */
  readonly wait: (wait: RunWait) => Effect.Effect<void>
  /** Takes the kind's wait `id` away: the run is `running` again when none is left. */
  readonly unwait: (id: string) => Effect.Effect<void>
  /**
   * Waits until `at` without doing anything: the run is `waiting` until then (a wait of the kind,
   * `id`, not for me, with its `until`), and stays so across a restart. Called again with the same
   * id (by `reattach`), it keeps its first `at`. The wait goes once the time came, never when the
   * body is interrupted; `lateMs`: how late it returned (the machine slept, Daive was off).
   */
  readonly sleepUntil: (wait: {
    readonly id: string
    readonly at: number
    readonly reason: Text
  }) => Effect.Effect<{ readonly lateMs: number }>
  /** Adds to the run's usage. */
  readonly addUsage: (usage: Usage) => Effect.Effect<void>
  /** A limit stopped it: its badge, and its line among what waits for me. */
  readonly limitReached: (limit: RunLimit) => Effect.Effect<void>
  /**
   * A line of its log (no secret, no text written by others). One that starts as Daive's own
   * (`[daive] `) is kept escaped, with a backslash.
   */
  readonly log: (line: string) => Effect.Effect<void>
  readonly produced: (target: LabelledRef) => Effect.Effect<void>
  /**
   * The page of Daive this run leads to: the launch dialog of a kind that `opensPage` goes there
   * once the run has it, and the run's page links to it. A path of Daive only (`isDaivePage`);
   * anything else dies, a bug of the kind.
   */
  readonly page: (path: string) => Effect.Effect<void>
  /**
   * The one line of what this run is doing now (`Round 7 · 3 failed`): kept on the run
   * (`RunSummary.now`), so that its lists and its page show it after its title. Each call replaces
   * the last; `null` clears it.
   */
  readonly now: (text: Text | null) => Effect.Effect<void>
  /**
   * Runs a function of any plugin for this run: its target resolved (the run's one target of its
   * kind when left out), its inputs and outputs checked, 30 s. A read runs, and so does a write the
   * kind says was approved beforehand (`CallRequest.approved`). Any other write asks me first: a
   * `Confirm` wait on the run, with the function's preview (the core's own, its label, its target
   * and its inputs, when it has no `confirm`), also in a run nobody launched, where the card waits
   * for my yes. "Cancel" fails it with `OperationCancelled`. Each write leaves a line in the run's
   * log, before it is sent: `[daive] write <function> on <target>: approved beforehand` (or
   * `confirmed`), never what it sends, and one more when the call then fails (`: failed`). No
   * line the body prints reads as one (the core escapes
   * them), and the line is kept past the cap of what the run prints; a log with no room left even
   * for it fails the write with `OperationFailed`, unsent. `CallRequest.leaving` runs after that
   * line, as the write leaves. An output of trust `outside` marks the
   * run `readOutside`; a `{ target }` output of a write is `produced`.
   *
   * An operation has no such path: a session's write always asks.
   *
   * In a dry run (`run.grant.shadow`), a write never leaves, approved beforehand or not: its
   * preview is made (a failure is the same as in a live run), it is held for me to read
   * (`WouldDo`), a line `[daive] write <function> on <target>: dry run, not sent` goes in the log,
   * and it answers `sent: false` with no outputs.
   */
  readonly call: (
    request: CallRequest,
  ) => Effect.Effect<Called, OperationFailed | OperationCancelled>
  /**
   * Makes a request that names secrets of mine, by the vault, which alone holds them. It leaves
   * without a card when I approved the code as it is on the vault's page, for a read (`GET`,
   * `HEAD`) or a write it declares. Otherwise I am asked on a `Confirm` wait that shows the request
   * as written, `{{NAME}}` in place of each value: at every write, and once per run for the reads
   * of the same secrets at the same address (at each one when the secret says to always ask). A
   * write leaves its line in the run's log, and is held in a dry run, as `call`'s. The answer is
   * outside text: the run is marked before the body has it. Never a redirect, an address or a
   * secret I did not accept: `OperationFailed`, with why.
   */
  readonly fetch: (
    request: SecretFetch,
  ) => Effect.Effect<SecretFetched, OperationFailed | OperationCancelled>
  /**
   * `record-event(name, inputs)`: records an event I wrote (Tooling › Events). `Refused`, with
   * why, for a name no file of mine declares and for inputs that are not exactly its fields. It
   * asks me nothing: it stays in Daive, and starts only what my automations allow. The core says
   * where it comes from: the run, what it read outside, and the reactions that led to it, so that
   * what an automation does by it counts against its limits; in a dry run, no automation starts on
   * it. `duplicate`: `once` had recorded it already. `event`: `null` when it was only checked.
   */
  readonly record: (
    event: EventRecord,
  ) => Effect.Effect<{ readonly event: string | null; readonly duplicate: boolean }, Refused>
  /** The rows the plugins keep of the outside services, read by whole names (`RunStores`). */
  readonly stores: RunStores
  /**
   * The same `Confirm` wait for a step of the kind's own that writes toward the outside:
   * `"allow"` once I said yes, `"deny"` when I said no.
   */
  readonly confirm: (request: ConfirmRequest) => Effect.Effect<"allow" | "deny">
  /**
   * Asks me, and waits days if it must: an `Ask` wait on the run (`ask:<id>`), the core's card
   * (`Host.RunWaits`) and its line in « Needs me », answered through `AnswerWait`, whose values are
   * checked against `form.fields`. The same `id` after a restart is the same question: an answer
   * I gave while no body listened is given back at once. Once the body has the answer, the wait
   * goes. `withdrawn`, when it ends first, takes the question away: `null`. Stop and a restart cut
   * it without taking it away (a restart keeps it for `reattach`).
   */
  readonly ask: (ask: {
    readonly id: string
    readonly form: AskForm
    readonly withdrawn?: Effect.Effect<void>
  }) => Effect.Effect<AskAnswer | null>
  /**
   * The body read text written outside on its own (a child that read some, a target's field, an
   * event): marks the run `readOutside` until it ends, so that the sessions and the children it
   * opens next start marked. A child's mark never reaches its parent otherwise.
   */
  readonly markOutside: Effect.Effect<void>
  /**
   * One round of `checks` now, in the run's folder, in my own shell, under the same admission as
   * the checks an action declares, judged again at each call: after text written by others it
   * asks me first, and a yes given then holds for that call only. A rule's run or a plugin's
   * trigger runs only commands I approved for this workspace, else a card asks (`Confirm`, as for
   * a write); my launch approves its own. `null` when I said no, and in a dry run (nothing to
   * check). No repair, no second try (a loop's check fails on purpose), nothing kept: the round
   * is the answer, and the kind keeps what it needs of it. Each command leaves one line in the
   * run's log, how it ended, never what it printed; what it printed is in `attempts`, cleaned,
   * cut and scrubbed. Stop and Pause stop the command with the body.
   */
  readonly check: (checks: Checks) => Effect.Effect<CheckRound | null>
  /** Runs it launches as its steps (child runs). */
  readonly children: RunChildren
  /** Its step journal. */
  readonly steps: RunStepJournal
}

/** Reading runs, for plugins (an action's stats, "what ran here" on a target's page). */
export class Runs extends Context.Service<
  Runs,
  {
    readonly get: (id: string) => Effect.Effect<Run, Refused>
    readonly list: (filter: RunFilter) => Effect.Effect<ReadonlyArray<RunSummary>>
    readonly changes: Stream.Stream<ReadonlyArray<RunSummary>>
    /**
     * A run's log as it is now: scrubbed of the vault's values, 1 MiB at most of what it printed
     * and 64 KiB more of Daive's own lines (`[daive] …`), empty when it has none. It may hold
     * repository content: others' text.
     */
    readonly log: (id: string) => Effect.Effect<string, Refused>
    /**
     * The core's Resume of a run, `interrupted` or `failed`, by its kind's `resume`: for a plugin
     * that offers its own way to go on (a cap raised for one run), checked as `ResumeRun`. A run
     * I am not behind (`grant.behind`: a rule's or a trigger's, or a step of one) goes on alone
     * again: like a launch alone, it is refused with why while automations are paused or their cap
     * at once is reached.
     * Whoever launched it, its body is entered with nobody behind it (`RunBehind`): a plugin's
     * Resume is never my gesture.
     */
    readonly resume: (id: string) => Effect.Effect<RunSummary, Refused>
  }
>()("@daive/sdk/server/Runs") {}
