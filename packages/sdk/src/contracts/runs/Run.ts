import { Effect, Schema } from "effect"
import { type Launchable, SESSION_KIND, Subject, subjectKey } from "../actions/Action.ts"
import { DrawnOutput } from "../actions/DrawnOutput.ts"
import { OperationPreview } from "../actions/OperationPreview.ts"
import { OutputSpec } from "../actions/Specs.ts"
import { Checked, Checks } from "../checks/Check.ts"
import { StoredGrant } from "../launch/Grant.ts"
import { InputSourceTag, LaunchedBy, LaunchRequest } from "../launch/Launch.ts"
import { ReceiptSummary } from "../receipts/Receipt.ts"
import { LinkCertainty } from "../targets/Link.ts"
import { TargetRef, TargetSummary, targetKey } from "../targets/Target.ts"
import { Text } from "../values/Text.ts"
import { Trust } from "../values/Trust.ts"
import { LabelledRef, Value } from "../values/Value.ts"
import { branchOfPlacement, PlannedPlacement } from "../workspaces/Placement.ts"
import { WorkspaceId } from "../workspaces/Workspace.ts"
import { AskAnswer, AskForm } from "./Ask.ts"
import { RunResult } from "./RunResult.ts"

export const RunStatus = Schema.Literals([
  "queued",
  "preparing",
  "running",
  "waiting",
  "succeeded",
  "failed",
  "cancelled",
  "interrupted",
])
export type RunStatus = typeof RunStatus.Type

/**
 * What the person must do now: durable, it survives a restart.
 * - `Session`: a request of a linked session (permission, question or plan). Derived by the core
 *   from the session's `pending`; the web shows the session's own card.
 * - `Reply`: the run waits for a message in its session (verdict `blocked`). Set by the kind;
 *   cleared by the core when the person sends a message to that session.
 * - `Kind`: a wait its action kind owns (`RunScope.wait` / `unwait`): a form, a delay, another
 *   run. `forMe: false` keeps the run `waiting` without asking me anything (its targets' activity
 *   stays `running`); `until`, when the kind expects it to end by itself (a delay), else `null`.
 * - `Child`: a child run (`run`) waits for me. Set and cleared by the core as the child's waits
 *   change, always for me: a child never says it waits for me itself, its parent does.
 * - `Confirm`: a write toward the outside waits for my yes: a function the body calls
 *   (`RunScope.call`), or a step of the kind's own (`RunScope.confirm`). Shows `preview`, with
 *   the function's `allow` / `deny` labels (the core's own when `null`); answered by
 *   `AnswerWait`. Always for me. Not kept across a restart: the body that asked is gone, and asks
 *   again when its kind follows the run again.
 * - `Ask`: the body asks me a question (`RunScope.ask`), `id` being `ask:<its id>`: `form`, drawn by
 *   the core's card, answered by `AnswerWait`, which checks the values and writes them in `answer`
 *   (then it no longer waits for me, but for its body to take it). Kept across a restart: the same
 *   id asked again is the same question, and an answer given while no body listens is never lost.
 *   It goes when the body took the answer, or when the body withdrew it.
 * - `Limit`: a linked session's turn waits for Claude's usage limit to reset (`Session.pause`),
 *   until `until`. Derived by the core from the session, as `Session`; never for me: it goes on by
 *   itself. Kept across a restart, so that a kind that can follow its run again does.
 */
export const Wait = Schema.TaggedUnion({
  Session: {
    id: Schema.String,
    since: Schema.Number,
    session: Schema.String,
    request: Schema.String,
  },
  Reply: { id: Schema.String, since: Schema.Number, session: Schema.String, reason: Text },
  Kind: {
    id: Schema.String,
    since: Schema.Number,
    reason: Text,
    forMe: Schema.Boolean,
    /** Epoch ms when the kind expects it to end by itself (a delay), else `null`. */
    until: Schema.NullOr(Schema.Number),
  },
  Child: { id: Schema.String, since: Schema.Number, run: Schema.String, reason: Text },
  Confirm: {
    id: Schema.String,
    since: Schema.Number,
    preview: OperationPreview,
    allow: Schema.NullOr(Text),
    deny: Schema.NullOr(Text),
  },
  Ask: {
    id: Schema.String,
    since: Schema.Number,
    form: AskForm,
    answer: Schema.NullOr(AskAnswer),
  },
  Limit: { id: Schema.String, since: Schema.Number, session: Schema.String, until: Schema.Number },
})
export type Wait = typeof Wait.Type

/** A wait an action kind owns (`RunScope.wait`). */
export type KindWait = Extract<Wait, { readonly _tag: "Kind" }>

/** A write that waits for my yes (`RunScope.call`, `RunScope.confirm`). */
export type ConfirmWait = Extract<Wait, { readonly _tag: "Confirm" }>

/** A question of the body (`RunScope.ask`). */
export type AskWait = Extract<Wait, { readonly _tag: "Ask" }>

/** The id of the `Ask` wait of the question `id` (`RunScope.ask`). */
export const askWaitId = (id: string): string => `ask:${id}`

/**
 * Whether `wait` asks something of me: a session's request and a reply always do, a kind's when it
 * says so, a question until I answered it, Claude's usage limit never.
 */
export const isWaitForMe = (wait: Wait): boolean =>
  wait._tag === "Kind"
    ? wait.forMe
    : wait._tag === "Ask"
      ? wait.answer === null
      : wait._tag !== "Limit"

/** A wait for Claude's usage limit (`Wait.Limit`). */
export type LimitWait = Extract<Wait, { readonly _tag: "Limit" }>

/** Cost is information only (an SDK estimate; nothing is billed per dollar on a subscription). */
export const Usage = Schema.Struct({
  costUsd: Schema.Number,
  durationMs: Schema.Number,
  turns: Schema.Number,
})
export type Usage = typeof Usage.Type

/**
 * What stopped an answer at its limit: Claude's turns (an agent's own cap), the cost, the
 * duration, or the number of steps of a kind's own.
 */
export const RunLimit = Schema.Literals(["turns", "cost", "duration", "steps"])
export type RunLimit = typeof RunLimit.Type

/** An input as the run received it. Kept in the run's own file only. */
export const ResolvedInput = Schema.Struct({
  name: Schema.String,
  value: Value,
  source: InputSourceTag,
  trust: Trust,
})
export type ResolvedInput = typeof ResolvedInput.Type

/** One line of what changed in a run's plan since I confirmed it: `what before → after`. */
export const PlanChange = Schema.Struct({
  what: Schema.String,
  before: Schema.String,
  after: Schema.String,
})
export type PlanChange = typeof PlanChange.Type

/**
 * What I want of a run that has not started: my intentions only. Why it waits is never written:
 * the queue's `admit` deduces it. `null` once it left the queue.
 */
export const Hold = Schema.Struct({
  /** Since when it waits for its turn: its creation, or my go-ahead. */
  since: Schema.Number,
  /** A lower rank goes first; a step has its root's. */
  rank: Schema.Number,
  /** Epoch ms before which it does not start, or `null`. */
  notBefore: Schema.NullOr(Schema.Number),
  /** It waits for my yes to this plan. */
  approval: Schema.Boolean,
  /** How many times its target did not answer at its start. */
  tries: Schema.Int,
  /** Why it waits for me, or why it tries again later. */
  note: Schema.NullOr(Text),
  /** What changed in its plan since I confirmed it, 5 at most. */
  changes: Schema.Array(PlanChange),
})
export type Hold = typeof Hold.Type

/** What a run takes while its family lives. Fixed when it is planned: the gate needs no catalog. */
export const Claims = Schema.Struct({
  /** `<workspace>` or `<workspace>#<branch>`; `null`: it changes no file of a workspace. */
  folder: Schema.NullOr(Schema.String),
  /** `<subjectKey>@<targetKey>` of an `exclusive` action, or `null`. */
  target: Schema.NullOr(Schema.String),
  /** Its kind always opens a session: held while Claude's limit is reached. */
  claude: Schema.Boolean,
})
export type Claims = typeof Claims.Type

/** What a run takes when it takes nothing: what a run kept before claims were reads as. */
export const NO_CLAIMS: Claims = { folder: null, target: null, claude: false }

/**
 * The folder a placement writes in, as the queue keys it: `<workspace>` for its own folder,
 * `<workspace>#<branch>` for a checkout of a branch. `Existing`, `Branch` and `Isolated` of the same
 * branch give the same key. `null` in no workspace: its folder is its own, nobody else's to wait for.
 */
export const folderKeyOf = (
  placement: Pick<PlannedPlacement, "workspace" | "checkout">,
): string | null => {
  const branch = branchOfPlacement(placement)
  return branch === null ? placement.workspace : `${placement.workspace}#${branch}`
}

/**
 * What a run of `launchable` placed at `placement` on `targets` takes while its family lives: its
 * folder unless it only reads (`effects: "read"`), its target when the action is `exclusive`
 * (`<subjectKey>@<targetKey>`), Claude when its kind always opens a session (`opensSession`,
 * `ActionKindInfo.alwaysOpensSession`).
 */
export const claimsOf = (
  launchable: Pick<Launchable, "subject" | "effects" | "exclusive">,
  placement: Pick<PlannedPlacement, "workspace" | "checkout">,
  targets: Readonly<Record<string, ReadonlyArray<TargetRef>>>,
  opensSession: boolean,
): Claims => {
  const first = Object.values(targets).flat()[0]
  return {
    folder: launchable.effects === "read" ? null : folderKeyOf(placement),
    target:
      launchable.exclusive === true && first !== undefined
        ? `${subjectKey(launchable.subject)}@${targetKey(first)}`
        : null,
    claude: opensSession,
  }
}

/** What a run owes the session it was launched from, once it ends (`RunSummary.tell`). */
export const RunTell = Schema.Literals(["wake", "next", "told"])
export type RunTell = typeof RunTell.Type

/**
 * What git counts in a run's folder since it began (`Run.base`): numbers, never a patch. `files`
 * counts the new ones too; `untracked`, those new files, whose lines are not counted.
 */
export const RunChanges = Schema.Struct({
  files: Schema.Int,
  untracked: Schema.Int,
  additions: Schema.Int,
  deletions: Schema.Int,
})
export type RunChanges = typeof RunChanges.Type

const RunSummaryFields = {
  id: Schema.String,
  subject: Subject,
  /** The definition's digest when it was planned. */
  digest: Schema.String,
  /** Snapshot of the launchable's label: a deleted action still shows. */
  label: Text,
  targets: Schema.Record(Schema.String, Schema.Array(LabelledRef)),
  /** Predicted while `queued`, real from `running` on. */
  placement: PlannedPlacement,
  launchedBy: LaunchedBy,
  /** The run of which it is a step, or `null`. Children are found by this field. */
  parent: Schema.NullOr(Schema.String),
  sessions: Schema.Array(Schema.String),
  status: RunStatus,
  waits: Schema.Array(Wait),
  /**
   * `waiting` on a wait for me (`isWaitForMe`), or `failed` / `interrupted` and not dismissed: its
   * page, the runs list and a notice say so, and its targets' activity is `waiting`. Never set on a
   * child run: its parent carries its waits (`Wait.Child`) and is the one line.
   */
  waitingForMe: Schema.Boolean,
  /**
   * It has read text of trust `outside` (an input, or a tool result in one of its sessions). Kept
   * until it ends, and given to every session it opens.
   */
  readOutside: Schema.Boolean,
  result: Schema.NullOr(RunResult),
  /** Also indexed as `produced` links. */
  produced: Schema.Array(LabelledRef),
  /** Why it failed, was interrupted ("Paused by me" when `paused`) or refused to resume. */
  error: Schema.NullOr(Text),
  /**
   * `interrupted` by my pause (`PauseRun`), not by a restart nor by its kind: no notice, and it
   * does not wait for me. Only ever `true` while `interrupted`.
   */
  paused: Schema.Boolean,
  /**
   * I abandoned it (`AbandonRun`) and its kind's own path for that runs. The run is `running` (or
   * `waiting`, on what the path waits for) until it ends `cancelled`. Only ever `true` while
   * `running` or `waiting`.
   */
  abandoning: Schema.Boolean,
  /** How the process ended, for a kind whose body is one; `null` for the others. */
  exit: Schema.NullOr(
    Schema.Struct({ code: Schema.NullOr(Schema.Number), signal: Schema.NullOr(Schema.String) }),
  ),
  /** A limit stopped the answer (`RunScope.limitReached`): its own badge. */
  limit: Schema.NullOr(RunLimit),
  usage: Schema.NullOr(Usage),
  /**
   * What I want of it while it is `queued` (`Hold`): its rank, my go-ahead, "not before"; `null`
   * once it left the queue. Read as `null` from a file kept before the queue.
   */
  hold: Schema.NullOr(Hold).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** What it takes while its family lives (`claimsOf`): fixed when it is planned. */
  claims: Claims.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NO_CLAIMS))),
  /** The batch it was launched with, or `null`. */
  group: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * Owed to the session that launched it once it ended: `wake`, a turn of its own when the session
   * is ready; `next`, with my next message; `told`, Claude read it. `null`: nobody asked.
   */
  tell: Schema.NullOr(RunTell).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * What Daive saw its sessions do, as one (`mergeReceipts` of their `Session.receipt`), written
   * when it ends; `null` before, for a run without a session, and from a file kept before receipts.
   */
  receipt: Schema.NullOr(ReceiptSummary).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * Where its checks stand (`Checked`): never a command nor its output. `null` while its body has
   * not ended well, and for an action without checks. Not `null` means its body ended: it is never
   * entered again, a Resume checks again.
   */
  checked: Schema.NullOr(Checked).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * The one line its kind says it is doing now (`RunScope.now`): `Round 7 · 3 failed`. Shown after
   * the run's title. `null` for none, and from a file kept before it.
   */
  now: Schema.NullOr(Text).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  createdAt: Schema.Number,
  startedAt: Schema.NullOr(Schema.Number),
  endedAt: Schema.NullOr(Schema.Number),
  updatedAt: Schema.Number,
}

/**
 * A run in lists (`WatchRuns`, what ran here). `shadow`: it is a dry run (its `grant.shadow`), so
 * that no list reads a dry run that succeeded as a real one.
 */
export const RunSummary = Schema.Struct({
  ...RunSummaryFields,
  shadow: Schema.optionalKey(Schema.Literal(true)),
})
export type RunSummary = typeof RunSummary.Type

/** One record for every launch. Steps are runs too. */
export const Run = Schema.Struct({
  ...RunSummaryFields,
  /**
   * What it may do (`Grant`), written when it was launched and never widened: who answers for it,
   * the widest mode of its sessions, how deep and how many more runs its tree may start. One that
   * cannot be read is the narrowest (`StoredGrant`). Not in lists: its page reads it.
   */
  grant: StoredGrant,
  /**
   * What was confirmed: "Run again" opens the dialog prefilled from it. Its `reuse` is what the
   * body starts again from (`RunScope.run.request.reuse`), read after a restart as well.
   */
  request: LaunchRequest,
  inputs: Schema.Array(ResolvedInput),
  /** Declared, typed, checked (`RunScope.output`). */
  outputs: Schema.Record(Schema.String, Value),
  /**
   * The form its outputs were drawn with when it succeeded, and the specs as they were; `null` for
   * an action that declares no form, or before it ends.
   */
  outputForm: Schema.NullOr(DrawnOutput),
  /**
   * What its parent gives every session it opens (`ChildLaunch.sessions`): plugin tools by full
   * name, and instructions added to the kind's own; `null` for none.
   */
  fromParent: Schema.NullOr(
    Schema.Struct({ tools: Schema.Array(Schema.String), instructions: Schema.String }),
  ),
  /**
   * It takes up the session of the ended run `run` (`ChildLaunch.continues`) instead of opening
   * one: `session`, sent `message` in place of its action's own prompt. Written by the core alone,
   * never from a launch request. Absent for every other run. Not in lists.
   */
  continues: Schema.optionalKey(
    Schema.Struct({ run: Schema.String, session: Schema.String, message: Schema.String }),
  ),
  /**
   * The page of Daive it leads to (`RunScope.page`, `isDaivePage`): the launch dialog goes there, and
   * the run's page links to it. `null` for none.
   */
  page: Schema.NullOr(Schema.String),
  /**
   * HEAD of its folder as it began to run; `null`: no repository, or its folder had changes
   * already (a count from there would blame it for them).
   */
  base: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** What changed in its folder since `base`, by anyone, read by git when it ends; `null` without. */
  changed: Schema.NullOr(RunChanges).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * The checks of its action as they were when it was made (`ActionDef.checks`): a resumed run
   * keeps its own. `null` for none. Not in lists.
   */
  checks: Schema.NullOr(Checks).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * The outputs its action declared when it was made: what it still checks when neither the
   * catalog nor the launch has the definition any more (a workflow deleted while its run waited).
   * `null` for a run made before it was kept. Not in lists.
   */
  declared: Schema.NullOr(Schema.Array(OutputSpec)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
})
export type Run = typeof Run.Type

/**
 * A path of Daive a run may lead to (`RunScope.page`): one `/` then not another, at most 2 000
 * characters, no backslash nor control character. Never a URL: a run cannot send me elsewhere.
 */
export const isDaivePage = (path: string): boolean =>
  path.length <= 2000 &&
  path.startsWith("/") &&
  !path.startsWith("//") &&
  ![...path].some((char) => char === "\\" || char.charCodeAt(0) < 0x20 || char === "\u007f")

/** The index's line: ids, refs, states and times only, never text. */
export const RunIndexLine = Schema.Struct({
  id: Schema.String,
  subject: Subject,
  targets: Schema.Array(TargetRef),
  /** `null`: it works in none. */
  workspace: Schema.NullOr(WorkspaceId),
  /** The branch of its checkout, `null` for `Main`: the worktree end of its `produced` links. */
  branch: Schema.NullOr(Schema.String),
  launchedBy: LaunchedBy,
  parent: Schema.NullOr(Schema.String),
  status: RunStatus,
  /** What it produced so far, so that `produced` links are rebuilt at start. */
  produced: Schema.Array(TargetRef),
  at: Schema.Number,
})
export type RunIndexLine = typeof RunIndexLine.Type

export const LogChunk = Schema.Struct({ offset: Schema.Number, text: Schema.String })
export type LogChunk = typeof LogChunk.Type

export const RunFilter = Schema.Struct({
  status: Schema.optionalKey(Schema.Array(RunStatus)),
  /** A `subjectKey` prefix: `agent:` for every run of the kind, `agent:fix-ci` for one action's. */
  subject: Schema.optionalKey(Schema.String),
  target: Schema.optionalKey(TargetRef),
  workspace: Schema.optionalKey(WorkspaceId),
  waitingForMe: Schema.optionalKey(Schema.Boolean),
  /** The children of this run. */
  parent: Schema.optionalKey(Schema.String),
  /** The runs launched from this session (`LaunchedBy.Session`). */
  session: Schema.optionalKey(Schema.String),
  /**
   * The runs a rule launched (`LaunchedBy.Rule`): the rule `id` of `owner`, or every rule of
   * `owner` without `id`.
   */
  rule: Schema.optionalKey(
    Schema.Struct({ owner: Schema.String, id: Schema.optionalKey(Schema.String) }),
  ),
  limit: Schema.Number,
})
export type RunFilter = typeof RunFilter.Type

/** What ran on a target: runs linked by ref (certain: launched on it, or that produced it), then sessions on the same branch (guesses, labelled as such). The web nests runs by `parent` and `launchedBy`. */
export const RanHere = Schema.Struct({
  runs: Schema.Array(RunSummary),
  guesses: Schema.Array(
    Schema.Struct({
      session: Schema.String,
      title: Schema.String,
      branch: Schema.String,
      updatedAt: Schema.Number,
    }),
  ),
})
export type RanHere = typeof RanHere.Type

/**
 * A target a session works on: one its run was launched on or produced (certain), then one of
 * another kind linked to those, as sure as that link. The core's own kinds (workspace, worktree)
 * are left out: the session's header names them.
 */
export const SessionTarget = Schema.Struct({ target: TargetSummary, certainty: LinkCertainty })
export type SessionTarget = typeof SessionTarget.Type

export const RUN_TRANSITIONS: Readonly<Record<RunStatus, ReadonlyArray<RunStatus>>> = {
  queued: ["preparing", "cancelled", "interrupted"],
  preparing: ["running", "failed", "cancelled", "interrupted"],
  running: ["waiting", "succeeded", "failed", "cancelled", "interrupted"],
  waiting: ["running", "failed", "cancelled", "interrupted"],
  succeeded: [],
  failed: ["running", "cancelled"],
  cancelled: [],
  interrupted: ["preparing", "running", "cancelled"],
}

/**
 * Whether the body of `run` ends with the first message of the session it opens, which goes on
 * without it: a session of the core's own kind. Never one Claude launched (Buddy, in its space):
 * its run follows it until Claude answered, so that its end says what came of it.
 */
export const endsAtFirstMessage = (run: Pick<Run, "subject" | "launchedBy">): boolean =>
  run.subject.kind === SESSION_KIND &&
  !(run.launchedBy._tag === "Session" && run.launchedBy.by === "claude")

/** Whether a run may go from `from` to `to`. */
export const canMove = (from: RunStatus, to: RunStatus): boolean =>
  RUN_TRANSITIONS[from].includes(to)

/**
 * Shown as finished. `succeeded` and `cancelled` are terminal; a `failed` run may still be resumed
 * when its kind can (an agent's turn error), or abandoned (`running` while its kind's own path
 * runs, else `cancelled` at once). `interrupted` is not ended: it waits for Resume, Stop or
 * Abandon.
 */
export const isEnded = (status: RunStatus): boolean =>
  status === "succeeded" || status === "cancelled" || status === "failed"

/** The statuses `AbandonRun` accepts. */
export const ABANDONABLE: ReadonlyArray<RunStatus> = ["running", "waiting", "failed", "interrupted"]

/** Whether `AbandonRun` accepts `run` now: one of `ABANDONABLE`, or abandoning already (it ends at once). */
export const canAbandon = (run: { readonly status: RunStatus; readonly abandoning: boolean }) =>
  run.abandoning || ABANDONABLE.includes(run.status)

/** Whether `PauseRun` accepts `run` now: running or waiting, and not abandoning. */
export const canPause = (run: { readonly status: RunStatus; readonly abandoning: boolean }) =>
  !run.abandoning && (run.status === "running" || run.status === "waiting")

/**
 * Under way: queued, preparing, running or waiting. Not the opposite of `isEnded`: an
 * `interrupted` run is neither (it waits for Resume or Stop).
 */
export const isRunUnderWay = (status: RunStatus): boolean =>
  status === "queued" || status === "preparing" || status === "running" || status === "waiting"
