import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { TryOutput } from "../checks/Check.ts"
import { CheckFreshness, RunChecksEvent } from "../checks/RunChecks.ts"
import { LaunchRefused, LaunchRequest } from "../launch/Launch.ts"
import { RunStart } from "../queue/QueueRpcs.ts"
import { WouldDos } from "../shadow/WouldDo.ts"
import { TargetRef } from "../targets/Target.ts"
import { KeyedChange } from "../values/KeyedChange.ts"
import { Refused } from "../values/Refused.ts"
import { WaitAnswer } from "./Ask.ts"
import { LogChunk, RanHere, Run, RunFilter, RunSummary, SessionTarget } from "./Run.ts"
import { RunStepRead, RunStepView } from "./RunStep.ts"

/** What changed in the step journal of a run (`WatchRunSteps`): a reset first, then by key. */
export const RunStepsChange = KeyedChange(RunStepView)
export type RunStepsChange = typeof RunStepsChange.Type

/** My answer to Claude's launch card (`AnswerLaunch`). */
export const LaunchAnswer = Schema.TaggedUnion({
  /** The requests as the card shows them now, each with its `seen`; `note`: why I changed them. */
  Launch: { requests: Schema.Array(LaunchRequest), note: Schema.optionalKey(Schema.String) },
  /** Not now: Claude reads `reason`, maybe "". */
  Decline: { reason: Schema.String },
})
export type LaunchAnswer = typeof LaunchAnswer.Type

/**
 * Runs and launch. Starting a run is the runs context's job, and runs depends on the catalog, not
 * the reverse. "Run again" has no RPC: the web opens the launch dialog prefilled from
 * `Run.request`.
 */
export class RunRpcs extends RpcGroup.make(
  /**
   * The one way to start anything from the web: the server plans again from the request, on
   * targets it reads again, and refuses when what would run differs from what the dialog showed.
   * `start` (absent: `InTurn`) is how it leaves the queue, as `SetRunStart` says. A start it cannot
   * take (`Now` while another family holds its folder or target, and `over` is false) leaves it
   * in its turn: the run is launched all the same, and the one sent back says where it is.
   * `tell` makes it my launch from the session `request.session` (its composer): a root launched
   * from it (`LaunchedBy.Session`, `by: "me"`) whose end is owed to it, in a turn of its own
   * (`wake`) or with my next message (`next`).
   */
  Rpc.make("Launch", {
    payload: {
      request: LaunchRequest,
      start: Schema.optionalKey(RunStart),
      tell: Schema.optionalKey(Schema.Literals(["wake", "next"])),
    },
    success: Schema.Struct({ run: RunSummary }),
    error: LaunchRefused,
  }),
  /**
   * Answers Claude's launch card `card` of the session `session`: a second answer is refused
   * (`notAsked`); `Launch` plans every request again, and one refusal starts none while the card
   * stays answerable. Never `AnswerPermission`, which refuses a card that carries a launch.
   */
  Rpc.make("AnswerLaunch", {
    payload: { session: Schema.String, card: Schema.String, answer: LaunchAnswer },
    success: Schema.Struct({ runs: Schema.Array(RunSummary) }),
    error: Schema.Union([LaunchRefused, Refused]),
  }),
  Rpc.make("WatchRuns", { payload: RunFilter, success: Schema.Array(RunSummary), stream: true }),
  Rpc.make("WatchRun", {
    payload: { id: Schema.String },
    success: Run,
    error: Refused,
    stream: true,
  }),
  /** Its log from `from` (a byte offset), then each chunk as it comes. */
  Rpc.make("WatchRunLog", {
    payload: { id: Schema.String, from: Schema.Number },
    success: LogChunk,
    error: Refused,
    stream: true,
  }),
  /**
   * The heads of the step journal of `run` (`RunStep`), each with its `progress` counted over the
   * keys `key[i].*`: a reset at once, then each change by key. Never the values: `ReadRunStep`.
   * A run Daive does not know, or whose journal it cannot read, is refused.
   */
  Rpc.make("WatchRunSteps", {
    payload: { run: Schema.String },
    success: RunStepsChange,
    error: Refused,
    stream: true,
  }),
  /** The head of the step `key` of `run` and its values; refused for a step it does not have. */
  Rpc.make("ReadRunStep", {
    payload: { run: Schema.String, key: Schema.String },
    success: RunStepRead,
    error: Refused,
  }),
  /**
   * What the dry run `run` and its steps held (`WouldDo`), in the order held, at once and then
   * each time one more is held. Empty for a run that is not a dry run.
   */
  Rpc.make("WatchWouldDos", {
    payload: { run: Schema.String },
    success: WouldDos,
    error: Refused,
    stream: true,
  }),
  /**
   * What its checks kept (`Kept`, first, then at each change), and what the command under way
   * printed so far (`Live`, four times a second at most): cleaned, cut and scrubbed. "Check again"
   * has no RPC of its own: it is `ResumeRun`.
   */
  Rpc.make("WatchRunChecks", {
    payload: { run: Schema.String },
    success: RunChecksEvent,
    error: Refused,
    stream: true,
  }),
  /**
   * Whether its folder still holds the files its last round of checks saw: a stamp of the folder
   * now, against the one taken after that round (never written in the repository).
   */
  Rpc.make("ReadCheckFreshness", {
    payload: { run: Schema.String },
    success: CheckFreshness,
    error: Refused,
  }),
  /**
   * "Try it": `command` run once in `path`, a folder of the workspace `workspace` (its own, below
   * it, or one of its worktrees; relative to the workspace's folder when not absolute), as a
   * check of a run is run (`ShellCommands`: my own shell, my rights, no secret of the vault in its
   * environment), at most as long as a check may. Sends what it printed so far as it prints
   * (`end` `null`), then once more when it ended. Closing the stream stops the command and its
   * process group. Nothing is kept, nothing is approved: it is my own gesture, with no run.
   */
  Rpc.make("TryCommand", {
    payload: { workspace: Schema.String, path: Schema.String, command: Schema.String },
    success: TryOutput,
    error: Refused,
    stream: true,
  }),
  /**
   * Final: the run ends `cancelled`. For a run whose kind has a path of its own for that, and that
   * runs, waits or is interrupted, it is `AbandonRun`; during an abandon, it ends it at once.
   */
  Rpc.make("StopRun", { payload: { id: Schema.String }, error: Refused }),
  /**
   * Interrupts the body like Stop (its live children stopped first) and moves the run to
   * `interrupted`, `paused`, with the reason "Paused by me": no notice, and it does not wait for
   * me; Resume takes it up again when its kind can. Refused, with why, unless it runs or waits
   * (`canPause`).
   */
  Rpc.make("PauseRun", { payload: { id: Schema.String }, error: Refused }),
  /**
   * Accepted from `running`, `waiting`, `failed` and `interrupted` (`ABANDONABLE`), else refused
   * with why. Stops the body and the live children, then, when its kind has a path of its own for
   * that, runs it with the run `running` and `abandoning`, and ends `cancelled` whatever the path
   * did (its failure as `error`); without one, ends `cancelled` at once. During the path, a second
   * Abandon or Stop ends it at once.
   */
  Rpc.make("AbandonRun", { payload: { id: Schema.String }, error: Refused }),
  /**
   * Resume: refused, with why, when the run or its kind cannot. A run whose body ended
   * (`checked` not `null`), failed by its checks or cut while they ran, is checked again: its
   * body is never entered again ("Check again").
   */
  Rpc.make("ResumeRun", { payload: { id: Schema.String }, success: RunSummary, error: Refused }),
  /**
   * My answer to a wait of a run, the one way to answer one. `Confirm` to a `Confirm` wait: `allow`
   * lets the write leave, else it is cancelled. `Ask` to an `Ask` wait: its values checked
   * against the question's fields (`checkAnswer`, the issues given), then written in the wait,
   * kept across a restart, and the body woken when it listens. Refused when the run has no such
   * wait (cut by a restart, withdrawn, taken), when the answer is not of its kind, and for a
   * question answered already (`This was answered already.`).
   */
  Rpc.make("AnswerWait", {
    payload: { run: Schema.String, wait: Schema.String, answer: WaitAnswer },
    error: Refused,
  }),
  /** Takes a failed or interrupted run out of "waiting for me" without resuming it. */
  Rpc.make("DismissRun", { payload: { id: Schema.String }, error: Refused }),
  Rpc.make("ListRanHere", { payload: { target: TargetRef }, success: RanHere, error: Refused }),
  /**
   * What the session `session` works on (`SessionTarget`), then again each time a link or its run
   * changes (the merge request its work opened); none for a session Daive does not hold.
   */
  Rpc.make("WatchSessionTargets", {
    payload: { session: Schema.String },
    success: Schema.Array(SessionTarget),
    stream: true,
  }),
) {}
