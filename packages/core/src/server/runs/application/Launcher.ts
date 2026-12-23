import { createHash, randomUUID } from "node:crypto"
import { join, resolve } from "node:path"
import {
  type AskAnswer,
  type AskForm,
  adoptedPlaceOf,
  adoptedRunOf,
  askWaitId,
  type Behind,
  busyNeeds,
  type CheckRound,
  ChecksMessages,
  CORE_SOURCE,
  canAbandon,
  canPause,
  checkAnswer,
  checkedStateOf,
  checksIssues,
  checkValue,
  claimsOf,
  endsAtFirstMessage,
  failedNamesOf,
  type GateRun,
  type Grant,
  type Hold,
  hereOf,
  isDaivePage,
  isEnded,
  isOutsideWorkspaces,
  isRequired,
  isRunUnderWay,
  issuePlace,
  issueWords,
  isUnderWay,
  LAUNCH_MANY_AT_MOST,
  LAUNCH_TARGETS_AT_MOST,
  type LabelledRef,
  type Launchable,
  type LaunchedBy,
  type LaunchedMany,
  LaunchMessages,
  LaunchRefused,
  type LaunchRequest,
  launchableIn,
  lowestTrust,
  MY_SECRETS,
  type Need,
  type OperationPreview,
  OUTPUT_LIMITS,
  OUTSIDE_WORKSPACES,
  type OutputSpec,
  outputsSize,
  type PermissionMode,
  type PlannedPlacement,
  placeOfNew,
  QueueMessages,
  Refused,
  type ResolvedInput,
  type Rule,
  type Run,
  RunMessages,
  type RunSummary,
  ranksFor,
  readsAsTarget,
  readTargets,
  reusedRunsOf,
  ruleKeyOf,
  type SecretRefused,
  SecretsMessages,
  type Session,
  SessionOrigin,
  SessionSpec,
  type Subject,
  secretRefusedText,
  subjectKey,
  type TargetRef,
  type TargetSnapshot,
  TargetsMessages,
  type Text,
  type Trust,
  type Value,
  type Wait,
  type WaitAnswer,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import {
  type ActionKind,
  type Called,
  type CallRequest,
  type ChildLaunch,
  type EventRecord,
  OperationCancelled,
  OperationFailed,
  RunFailed,
  type RunScope,
  type RunStores,
  type RunWait,
  type SecretFetch,
  type SecretFetched,
  type TriggerLaunch,
} from "@daive/sdk/server"
import {
  Cause,
  Clock,
  Context,
  Deferred,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  Result,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { type BrokeredRequest, isRead, namesInHeaders } from "../../../keeper/index.ts"
import {
  Catalog,
  isWrite,
  Operations,
  outputTrust,
  Planner,
  previewOf,
  producedBy,
  runCall,
} from "../../catalog/index.ts"
import { EventRecorder } from "../../events/index.ts"
import {
  Home,
  isWithin,
  PLUGINS_DATA_FOLDER,
  PluginGate,
  Redactor,
  realPathOf,
} from "../../platform/index.ts"
import {
  inEnglish,
  Keeper,
  refusedWords,
  requestCardOf,
  SECRET_REQUEST,
} from "../../secrets/index.ts"
import { Preferences } from "../../settings/index.ts"
import { WouldDos } from "../../shadow/index.ts"
import { Workspaces } from "../../workspaces/index.ts"
import { checkAdmissionOf } from "../domain/checkAdmission.ts"
import {
  ancestorRunsOf,
  gateRunOf,
  planChangesOf,
  queuedRootsOf,
  retryAt,
  rootOf,
  sameClaims,
} from "../domain/gate.ts"
import {
  type Ancestor,
  ancestorsOf,
  grantOf,
  openingMode,
  refusedBelow,
  startedAlone,
} from "../domain/grants.ts"
import { WRITE_NOT_LOGGED } from "../domain/modelTexts.ts"
import { endsInSilence } from "../domain/notices.ts"
import { repairMessage, worthRepairing } from "../domain/repairMessage.ts"
import {
  drawnOutputOf,
  failedWith,
  followingSessions,
  holdOf,
  isLive,
  moved,
  nextStepOf,
  summaryOf,
  targetRefsOf,
  triggerKeyOf,
  withHold,
  withWaits,
  writeFailedLineOf,
  writeHeldLineOf,
  writeLineOf,
} from "../domain/runRecord.ts"
import { RUN_ATTRIBUTE, RUN_SPAN } from "../domain/spans.ts"
import { AloneStill } from "../ports/AloneStill.ts"
import { LinkedSessions } from "../ports/LinkedSessions.ts"
import { RunClock } from "../ports/RunClock.ts"
import { RunStoreReads } from "../ports/RunStoreReads.ts"
import { CheckApprovals } from "./CheckApprovals.ts"
import { Checks } from "./Checks.ts"
import { RunLog } from "./RunLog.ts"
import { RunReceipts, sealed } from "./RunReceipts.ts"
import { RunSteps } from "./RunSteps.ts"
import { RunStore } from "./RunStore.ts"
import { stopRunWith } from "./stopRun.ts"

/** How many questions whose answer a body took are remembered, to tell a late answer so. */
const TAKEN_KEPT = 1_000

/** How long, after a restart, a waiting run waits for its kind's plugin to load before it is interrupted. */
export const REATTACH_WAIT = "60 seconds"

/** A queued root waiting longer than this is planned again before it starts. */
export const REPLAN_AFTER_MS = 60_000

/**
 * The id of the run a rule launches on an event: the same for the same `<owner>/<rule>` and event
 * (SHA-256, shaped as a UUID), so that a firing launched twice makes one run.
 */
export const ruleRunIdOf = (rule: string, event: string): string => {
  const hex = createHash("sha256").update(`${rule}@${event}`).digest("hex")
  return `run-${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

/**
 * How a run's body is entered; `cancel`: its kind's abandon path; `checks`: its checks again, its
 * body never (it ended: "Check again", a resume of a run cut while they ran); `repair`: its kind's
 * one repair, after its checks failed (by its check phase alone, never forked).
 */
type Entry = "start" | "resume" | "reattach" | "cancel" | "checks" | "repair"

/** What a run's end reads of its action: its outputs, and the form they are drawn with. */
type RunOutputs = Pick<Launchable, "outputs"> & Partial<Pick<Launchable, "output">>

const refusedLaunch = (needs: LaunchRefused["needs"], message: Text) =>
  new LaunchRefused({ needs, message })

/**
 * The placement of a child run in its parent's folder (`ChildLaunch.place: "parent"`): the same
 * workspace and folder, the checkout as one that exists (no new worktree; the child owns none).
 * `own`, the child's own, when one of the two works in no workspace: the folder of such a run is
 * nobody else's.
 */
const inParentOf = (parent: Run, own: PlannedPlacement): PlannedPlacement => {
  const { workspace, checkout, path } = parent.placement
  if (workspace === null || own.workspace === null) return own
  return {
    workspace,
    checkout:
      checkout._tag === "Main" ? checkout : { _tag: "Existing", branch: checkout.branch, path },
    path,
  }
}

/** The targets of a run, by their role; none for an action launched on nothing. */
const targetsBy = (role: string, targets: ReadonlyArray<TargetSnapshot>): Run["targets"] =>
  targets.length === 0
    ? {}
    : {
        [role]: targets.map(({ ref, label }) => ({ kind: ref.kind, id: ref.id, label })),
      }

/** The sentence of a refused plan, by its needs: "Already running on …" names the target. */
const refusalOf = (needs: ReadonlyArray<Need>, known: boolean): Text => {
  const busy = needs.find((need) => need._tag === "Busy")
  if (known && busy?._tag === "Busy" && !needs.some((need) => need._tag === "TargetGone")) {
    return LaunchMessages.text("busy", { target: busy.target.label })
  }
  return LaunchMessages.text(
    needs.some((need) => need._tag === "TargetGone")
      ? "targetGone"
      : !known
        ? "unknownAction"
        : "refused",
  )
}

/** The worktree a session of `run` works in, when its placement is one. */
const worktreeOf = (run: Run) => {
  const checkout = run.placement.checkout
  if (checkout === null) return undefined
  switch (checkout._tag) {
    case "Main":
      return undefined
    case "Existing":
      return { path: run.placement.path, branch: checkout.branch, owned: false }
    case "Isolated":
    case "Branch":
      return { path: run.placement.path, branch: checkout.branch, owned: true }
  }
}

/** What a session opened for a run gets, whatever its spec asks for. */
export interface SessionBounds {
  /** The mode asked for, within the run's grant (`openingMode`). */
  readonly permissionMode: PermissionMode | undefined
  /** The run's grant, kept on the session: nobody behind it, a write from it is refused. */
  readonly grant: Grant
  /** The run read outside text: the session starts marked. */
  readonly readOutside: boolean
}

/** The run whose body runs now, and what a session opened for it gets. */
export interface RunBodyContext {
  readonly run: string
  /** It is a dry run (`grant.shadow`): what a plugin records from its body is marked so. */
  readonly shadow: boolean
  readonly bounds: (asked: PermissionMode | undefined) => Effect.Effect<SessionBounds>
}

/**
 * Set by the launcher around a run's body, and only there: a session a plugin opens from it
 * through its `Sessions` facet, not `RunScope.openSession`, gets the run's bounds all the same
 * (its grant, and its mode at most; marked). `null` elsewhere.
 */
export const RunBody = Context.Reference<RunBodyContext | null>("@daive/core/server/runs/RunBody", {
  defaultValue: () => null,
})

/** What a new run is made of, once planned (`create`). */
interface Made {
  readonly request: LaunchRequest
  readonly by: LaunchedBy
  readonly launchable: Launchable
  readonly role: string
  readonly targets: ReadonlyArray<TargetSnapshot>
  readonly placement: PlannedPlacement
  readonly inputs: ReadonlyArray<ResolvedInput>
  readonly parent: Run | undefined
  readonly fromParent: Run["fromParent"]
  /** The session of an ended run it takes up (`Run.continues`); absent: it opens its own. */
  readonly continues?: Run["continues"]
  /** What it may do (`grantOf`): written once, never widened. */
  readonly grant: Grant
  /** It starts from what someone else wrote: an event of the outside a rule fired on. */
  readonly readOutside?: boolean
  /** What it owes the session it is launched from once it ends (`Run.tell`); absent: nothing. */
  readonly tell?: Run["tell"]
  /** It waits in the queue for my go-ahead, saying why (`Hold.approval`, `Hold.note`). */
  readonly approval?: Text | null
  /** It waits in the queue until then (`Hold.notBefore`); a root's only. */
  readonly notBefore?: number
}

/** What a rule's firing gives its launch (`launchByRule`). */
export interface RuleFiring {
  /** The id of the event it fired on. */
  readonly event: string
  /** How many rules led to it, this one included. */
  readonly depth: number
  /** What the event happened to: the target of the launch; `null` for an event about no entity. */
  readonly target: TargetRef | null
  /** With no target: the workspace it runs in (the one of the run the event happened in, the rule's own). */
  readonly workspace?: string | null | undefined
  /** The event was written outside (`trust: outside`): the run starts `readOutside`. */
  readonly outside?: boolean | undefined
  /** The inputs the rule takes from its event (`inputsFromEvent`): they win over those it fixes. */
  readonly inputs?: Readonly<Record<string, Value>> | undefined
  /** I gave this firing my go-ahead myself: it was not launched alone (`LaunchedBy.Rule.released`). */
  readonly released?: boolean | undefined
  /**
   * Its run waits in the queue for my go-ahead, saying why (a rule that asks first, one past the
   * cap of its day): `Hold.approval`, `Hold.note`. Absent: it starts in its turn, alone.
   */
  readonly approval?: Text | null | undefined
  /**
   * Refused (`Need.Busy`) when a run of the rule's action is under way on the target, checked
   * with the launch itself: a launch of mine made meanwhile is never doubled by the rule's.
   */
  readonly notTwice?: boolean | undefined
  /** A dry run (`Grant.shadow`): refused when its kind does not say it can. */
  readonly shadow?: boolean | undefined
}

/**
 * The one way to start anything, and what follows: a launch writes its run `queued` (with what I
 * want of it, `Hold`, and what it takes, `Claims`), the queue's `Gate` admits it, then
 * `startAdmitted` prepares the checkout, runs the body (an action kind's `start`), follows the waits
 * from the linked sessions, the outputs and the end. Sessions are opened through the `Sessions`
 * service alone: nothing here reaches Claude Code. At start, the queue stays as it was, what a
 * restart cut is interrupted (with the queued steps of a run it cut), and a waiting run whose kind
 * can `reattach` is followed again (one whose session waits for Claude's usage limit included); the
 * turns a run interrupted so left paused are stopped.
 */
export class Launcher extends Context.Service<
  Launcher,
  {
    /**
     * A launch the person confirmed in a dialog (`seen`). With `notBefore`, a root is written held
     * in the queue until then (`RunStart.NotBefore`), so that the gate never starts it before.
     */
    readonly launch: (
      request: LaunchRequest,
      by: LaunchedBy,
      options?: { readonly notBefore?: number },
    ) => Effect.Effect<Run, LaunchRefused>
    /**
     * A batch I confirmed (`LaunchMany`): each request planned and checked as `launch` does, four
     * at a time, then the runs it allows written at once, labelled with one `group`, queued one
     * after the other. A refused one never stops the others; refused whole past
     * `LAUNCH_MANY_AT_MOST`.
     */
    readonly launchMany: (
      requests: ReadonlyArray<LaunchRequest>,
    ) => Effect.Effect<LaunchedMany, Refused>
    /**
     * Every request planned (each `seen` checked), refused at the first need, then all created at
     * once, roots (`parent: null`) with one `group` when there are several: a launch from a
     * session (`LaunchedBy.Session`), which I confirmed on a card. The session must be held and
     * somebody behind it; it counts as the ancestor of what it launched (`refusedBelow`). Each run
     * gets `grant`, owes `tell` and starts `readOutside` when `outside`.
     */
    readonly launchAll: (
      requests: ReadonlyArray<LaunchRequest>,
      by: LaunchedBy,
      options: { readonly tell: Run["tell"]; readonly outside: boolean; readonly grant: Grant },
    ) => Effect.Effect<ReadonlyArray<Run>, LaunchRefused>
    /**
     * A launch by the tool `tool` (`<plugin>.<name>`) of the session `session`, to answer its call
     * `toolUse` (`SessionCall.launch`): no card asked me, so it may do no more than the session
     * (its grant, narrowed; nobody behind it, or a dry run, stays so). A step of the run the
     * session works for while that one lives, so that it counts in its tree, waits on it and stops
     * with it; else a root, whose end the call tells Claude. The session counts as its ancestor
     * (`refusedBelow`); what it read outside marks the run.
     */
    readonly launchByTool: (
      request: LaunchRequest,
      from: {
        readonly session: string
        readonly toolUse: string | null
        readonly tool: string
      },
    ) => Effect.Effect<Run, LaunchRefused>
    /** A child of the run `parent`, launched by its body (`RunScope.children.launch`). */
    readonly launchChild: (parent: string, child: ChildLaunch) => Effect.Effect<Run, LaunchRefused>
    /**
     * A child of the run `parent` whose step is numbered: `<prefix>#<n>` (`review#2`), one past the
     * highest its siblings of that prefix carry, so a resume or a restart goes on counting.
     */
    readonly launchNumbered: (
      parent: string,
      prefix: string,
      child: Omit<ChildLaunch, "step">,
    ) => Effect.Effect<Run, LaunchRefused>
    /**
     * A launch of the plugin `plugin`'s trigger, by the firing engine alone, which holds it to the
     * cap of its day (`TriggerEngine.launchFor`): planned with no dialog, with
     * `LaunchedBy.Trigger { trigger: "<plugin>/<trigger>" }`, nobody behind it, its sessions in my
     * default mode at most. `approval`: its run waits in the queue for my go-ahead, saying why.
     */
    readonly launchByTrigger: (
      plugin: string,
      launch: TriggerLaunch,
      approval?: Text | null,
    ) => Effect.Effect<Run, LaunchRefused>
    /**
     * A launch of a rule, by the firing engine alone: planned as a trigger's, on the event's
     * target. A firing I released is mine (`ME_GRANT`); one that fired alone has the rule behind
     * it, its sessions in my default permission mode at most, whoever owns the rule. An event with
     * no target places it in `workspace`.
     */
    readonly launchByRule: (rule: Rule, firing: RuleFiring) => Effect.Effect<Run, LaunchRefused>
    /**
     * The Resume of the run `id`: mine (`ResumeRun`), or a plugin's (`byPlugin`, through
     * `TriggerEngine.resumeFor`), which is never my gesture: its body is told nobody is behind it.
     */
    readonly resume: (
      id: string,
      options?: { readonly byPlugin?: boolean },
    ) => Effect.Effect<RunSummary, Refused>
    /**
     * Stop: final. For a run whose kind has `cancel`, and that runs, waits or is interrupted, it
     * is `abandon`; during an abandon, it ends it at once.
     */
    readonly stop: (id: string) => Effect.Effect<void, Refused>
    /** `PauseRun`. */
    readonly pause: (id: string) => Effect.Effect<void, Refused>
    /** `AbandonRun`. */
    readonly abandon: (id: string) => Effect.Effect<void, Refused>
    /** My answer to the wait `wait` of the run `run`, a write's or a question's (`AnswerWait`). */
    readonly answerWait: (
      run: string,
      wait: string,
      answer: WaitAnswer,
    ) => Effect.Effect<void, Refused>
    /**
     * Starts the queued run `id` the queue's gate admitted, or that I start now: the core's alone,
     * never an RPC. A root that waited longer than `REPLAN_AFTER_MS` is planned again first: a
     * target that does not answer tries again later, a plan with other needs ends the run
     * `cancelled`, a plan that changed waits for my go-ahead (or, for a run started alone, takes
     * the new plan). Nothing starts once it is no longer `queued` (a Stop came in between).
     */
    readonly startAdmitted: (id: string) => Effect.Effect<void>
    /**
     * The run `id`, while it still waits in the queue, leaves it: `cancelled`, `why` its error.
     * `false` when it no longer was `queued` (it started, or ended): nothing changes then.
     */
    readonly cancelQueued: (id: string, why: Text) => Effect.Effect<boolean>
    /**
     * The run `id`, while it waits in the queue for my go-ahead, becomes a dry run
     * (`grant.shadow`): my go-ahead then launches it so. `false`, nothing changed, when it no
     * longer waits for it, or when its kind cannot run dry.
     */
    readonly dryRunQueued: (id: string) => Effect.Effect<boolean>
  }
>()("@daive/core/server/runs/Launcher") {
  static readonly layer = Layer.effect(
    Launcher,
    Effect.gen(function* () {
      const store = yield* RunStore
      const planner = yield* Planner
      const catalog = yield* Catalog
      const operations = yield* Operations
      const workspaces = yield* Workspaces
      const sessions = yield* LinkedSessions
      const runLog = yield* RunLog
      const recorder = yield* EventRecorder
      const runSteps = yield* RunSteps
      const storeReads = yield* RunStoreReads
      const clock = yield* RunClock
      const aloneStill = yield* AloneStill
      const preferences = yield* Preferences
      const home = yield* Home
      const redactor = yield* Redactor
      const wouldDos = yield* WouldDos
      const keeper = yield* Keeper
      const gate = yield* PluginGate
      const fs = yield* FileSystem.FileSystem
      const receipts = yield* RunReceipts
      const checks = yield* Checks
      const checkApprovals = yield* CheckApprovals
      const { halt, stop: stopNow } = stopRunWith(store, sessions, receipts)
      const layerScope = yield* Effect.scope

      /** Whether every run of the kind of `subject` opens a session of Claude (`Claims.claude`). */
      const opensSession = (subject: Subject) =>
        Effect.map(
          Effect.option(catalog.kindOf(subject)),
          (kind) => Option.isSome(kind) && kind.value.alwaysOpensSession === true,
        )

      /** Whether the kind of `subject` says its runs can be dry runs (`ActionKind.dryRuns`). */
      const dryRunsOf = (subject: Subject) =>
        Effect.map(
          Effect.option(catalog.kindOf(subject)),
          (kind) => Option.isSome(kind) && kind.value.dryRuns === true,
        )

      const update = (id: string, f: (run: Run, now: number) => Run) =>
        Effect.orDie(store.update(id, f))

      /** A body's cause as the log may keep it: scrubbed of the vault's secrets. */
      const loggable = (cause: Cause.Cause<unknown>) =>
        Effect.map(redactor.scrubber, (scrub) => scrub(Cause.pretty(cause)))

      /** The `Confirm` waits a body awaits now, by `<run>\u0000<wait>`: gone with a restart. */
      const answers = new Map<string, Deferred.Deferred<boolean>>()
      const answerKey = (run: string, wait: string) => `${run}\u0000${wait}`
      /**
       * The questions a body took its answer of, by `answerKey`: one more answer to one of them
       * (another tab) is told that it was answered already, not that nothing waits. Gone with a
       * restart; the oldest go past `TAKEN_KEPT`.
       */
      const taken = new Set<string>()
      const markTaken = (key: string) => {
        taken.add(key)
        for (const old of taken) {
          if (taken.size <= TAKEN_KEPT) break
          taken.delete(old)
        }
      }

      /** Links `targets` to the run `id` as `produced`, each once; refused for an id that names no run. */
      const producedOn = (id: string, targets: ReadonlyArray<LabelledRef>) =>
        targets.length === 0
          ? Effect.void
          : Effect.asVoid(
              store.update(id, (current, now) => {
                const fresh = targets.filter(
                  (ref, i) =>
                    targets.findIndex((it) => it.kind === ref.kind && it.id === ref.id) === i &&
                    !current.produced.some((it) => it.kind === ref.kind && it.id === ref.id),
                )
                return fresh.length === 0
                  ? current
                  : { ...current, produced: [...current.produced, ...fresh], updatedAt: now }
              }),
            )
      const addProduced = (id: string, targets: ReadonlyArray<LabelledRef>) =>
        Effect.orDie(producedOn(id, targets))

      /** Marks the run `id` as having read outside text, once. */
      const markOutside = (id: string) =>
        Effect.asVoid(
          update(id, (current, now) =>
            current.readOutside ? current : { ...current, readOutside: true, updatedAt: now },
          ),
        )

      /**
       * Puts a `Confirm` wait on the run `id` and waits for my answer (`AnswerWait`): `true` for
       * yes. The wait goes when answered, or when the body is interrupted (Stop).
       */
      const askConfirm = (
        id: string,
        preview: OperationPreview,
        labels: { readonly allow?: Text | undefined; readonly deny?: Text | undefined },
      ) =>
        Effect.gen(function* () {
          const wait = `confirm:${randomUUID()}`
          const answer = yield* Deferred.make<boolean>()
          const since = yield* Clock.currentTimeMillis
          answers.set(answerKey(id, wait), answer)
          yield* update(id, (current, now) =>
            withWaits(
              current,
              [
                ...current.waits,
                {
                  _tag: "Confirm",
                  id: wait,
                  since,
                  preview,
                  allow: labels.allow ?? null,
                  deny: labels.deny ?? null,
                },
              ],
              now,
            ),
          )
          return yield* Deferred.await(answer).pipe(
            Effect.ensuring(
              Effect.andThen(
                Effect.sync(() => answers.delete(answerKey(id, wait))),
                update(id, (current, now) =>
                  current.waits.some((it) => it.id === wait)
                    ? withWaits(
                        current,
                        current.waits.filter((it) => it.id !== wait),
                        now,
                      )
                    : current,
                ),
              ),
            ),
          )
        })

      /**
       * Asks me the question `ask.id` on the run `id` (`RunScope.ask`): its `Ask` wait, put once
       * (the same id after a restart is the same question), until an answer is in it or
       * `withdrawn` ends first; then the wait goes. Cut (Stop, a restart), it stays.
       */
      const askMe = (
        id: string,
        ask: {
          readonly id: string
          readonly form: AskForm
          readonly withdrawn?: Effect.Effect<void> | undefined
        },
      ) =>
        Effect.gen(function* () {
          const wait = askWaitId(ask.id)
          const since = yield* Clock.currentTimeMillis
          yield* update(id, (current, now) =>
            current.waits.some((it) => it.id === wait)
              ? current
              : withWaits(
                  current,
                  [
                    ...current.waits,
                    { _tag: "Ask", id: wait, since, form: ask.form, answer: null },
                  ],
                  now,
                ),
          )
          // The answer, from the wait itself: given before this body listened, or while it does.
          const answered = SubscriptionRef.changes(store.runs).pipe(
            Stream.map((runs) => {
              const held = runs.get(id)?.waits.find((it) => it.id === wait)
              return held?._tag === "Ask" ? held.answer : null
            }),
            Stream.filter((answer): answer is AskAnswer => answer !== null),
            Stream.runHead,
            Effect.flatMap((found) =>
              Option.isSome(found) ? Effect.succeed(found) : Effect.never,
            ),
          )
          const outcome: Option.Option<AskAnswer> = yield* ask.withdrawn === undefined
            ? answered
            : Effect.raceFirst(answered, Effect.as(ask.withdrawn, Option.none<AskAnswer>()))
          if (Option.isSome(outcome)) markTaken(answerKey(id, wait))
          yield* update(id, (current, now) =>
            current.waits.some((it) => it.id === wait)
              ? withWaits(
                  current,
                  current.waits.filter((it) => it.id !== wait),
                  now,
                )
              : current,
          )
          return Option.getOrNull(outcome)
        })

      /**
       * A function called by the body of `id`, with the derived tool's checks (`Operations`): the
       * target and the inputs; then a write asks me, on the function's preview or the core's own,
       * unless its kind says I approved it beforehand; its line in the log (and one more when the
       * call then fails); the call, and what comes of it (outside text marks the run, a write's
       * targets are `produced`).
       */
      const call = (id: string, request: CallRequest) =>
        // A call into the code of the plugin the function is of (`<plugin>.<name>`): counted, so
        // that it is not swapped under the call, and held while it is.
        gate.within(
          request.function.split(".")[0] ?? "",
          { kind: "call", label: request.function, href: `/runs/${id}` },
          callNow(id, request),
        )

      /** The call of `call`, once in its plugin's gate. */
      const callNow = (id: string, request: CallRequest) =>
        Effect.gen(function* () {
          const run = yield* Effect.orDie(store.get(id))
          const prepared = yield* operations.prepare(
            request.function,
            request.target === undefined
              ? { _tag: "OfRun", targets: run.targets }
              : { _tag: "Ref", ref: request.target },
            request.inputs,
          )
          const spec = prepared.operation
          let preview: OperationPreview | null = null
          // A dry run holds every write, approved beforehand or not: nothing leaves through Daive.
          if (isWrite(spec) && run.grant.shadow) {
            // Made as for a live run: what fails there (writes not allowed) fails here.
            const held = yield* previewOf(prepared)
            yield* wouldDos.hold({
              run: id,
              session: null,
              door: "function",
              name: request.function,
              preview: held,
              at: yield* Clock.currentTimeMillis,
            })
            if (!(yield* runLog.note(id, writeHeldLineOf(spec.id, prepared.target)))) {
              return yield* new OperationFailed({
                message: TargetsMessages.text("writeNotLogged"),
                reason: WRITE_NOT_LOGGED,
              })
            }
            return { outputs: {}, preview: held, sent: false } satisfies Called
          }
          if (isWrite(spec)) {
            const approved = request.approved === true
            if (!approved) {
              // Whoever launched the run and whatever it read: nothing leaves without my yes.
              preview = yield* previewOf(prepared)
              const allowed = yield* askConfirm(id, preview, {
                allow: spec.confirm?.allow,
                deny: spec.confirm?.deny,
              })
              if (!allowed) {
                return yield* new OperationCancelled({
                  message: TargetsMessages.text("operationCancelled"),
                })
              }
            }
            // Its line, which nothing the body prints can pass for, or it does not leave.
            if (!(yield* runLog.note(id, writeLineOf(spec.id, prepared.target, approved)))) {
              return yield* new OperationFailed({
                message: TargetsMessages.text("writeNotLogged"),
                reason: WRITE_NOT_LOGGED,
              })
            }
            // Its kind's last word before it leaves: after my yes and after the line above.
            if (request.leaving !== undefined) yield* request.leaving
          }
          /** What a result does to the run: outside text marks it, a write's targets are its. */
          const follow = (outputs: Readonly<Record<string, Value>>) =>
            Effect.gen(function* () {
              yield* addProduced(id, producedBy(spec, outputs))
              const outside =
                prepared.outside ||
                spec.trust === "outside" ||
                Object.keys(outputs).some((name) => outputTrust(spec, name) === "outside")
              if (outside) yield* markOutside(id)
            })
          const outputs = yield* runCall(prepared).pipe(
            Effect.tapError((failed) =>
              Effect.gen(function* () {
                // Its line read as if it left: the next one says it did not, or not whole.
                if (isWrite(spec)) {
                  yield* runLog.note(id, writeFailedLineOf(spec.id, prepared.target))
                }
                if (failed.partial !== undefined) yield* follow(failed.partial)
              }),
            ),
          )
          yield* follow(outputs)
          return {
            outputs: Object.fromEntries(
              Object.entries(outputs).map(([name, value]) => [
                name,
                { value, trust: outputTrust(spec, name, prepared.outside) as Trust },
              ]),
            ),
            preview,
            sent: true,
          } satisfies Called
        })

      /** The reads I said yes to, by run: the same secrets, at the same address, ask once a run. */
      const readsAllowed = new Map<string, Set<string>>()

      /**
       * A request that names secrets of mine, made by the vault for the body of `id`
       * (`RunScope.fetch`): the vault says whether it leaves by itself or is shown to me first; a
       * write leaves its line in the log, and a dry run holds it.
       */
      const fetchWith = (id: string, asked: SecretFetch) =>
        Effect.gen(function* () {
          const { use, headers, body } = asked
          const method = asked.method.toUpperCase()
          const names = namesInHeaders(headers)
          const refuse = (message: Text) =>
            new OperationFailed({ message, reason: inEnglish(message) })
          if (names.length === 0) return yield* refuse(SecretsMessages.text("unnamed"))
          const undeclared = names.find((name) => !use.secrets.includes(name))
          if (undeclared !== undefined) {
            return yield* refuse(SecretsMessages.text("undeclared", { name: undeclared }))
          }
          const request = (confirmed: boolean): BrokeredRequest => ({
            caller: { kind: "code", user: use.user, digest: use.digest, confirmed },
            method,
            url: asked.url,
            headers,
          })
          const refused = (why: SecretRefused) =>
            new OperationFailed({ message: secretRefusedText(why), reason: refusedWords(why) })
          const run = yield* Effect.orDie(store.get(id))
          const writes = !isRead(method)
          const verdict = yield* keeper.judge(request(false)).pipe(Effect.mapError(refused))
          const vault = yield* keeper.state
          // Code I have not approved as it is: what it asks waits on the vault's page, for the
          // next time, whatever I answer here. Not for a trial, whose code is no one's yet.
          if (
            asked.everyWriteAsks !== true &&
            !vault.uses.some((one) => one.user === use.user && one.digest === use.digest)
          ) {
            yield* keeper.requestUse(use).pipe(Effect.mapError(refused))
          }
          const address = new URL(asked.url)
          const card = Effect.map(redactor.scrubber, (scrub) => {
            const made = requestCardOf({ method, url: asked.url, headers, body })
            return {
              ...made,
              text: made.text === null ? null : scrub(made.text),
              facts: made.facts.map((fact) => ({ ...fact, value: scrub(fact.value) })),
            }
          })
          // Its address without what follows `?`, which may say more than a log should keep.
          const line = `${method} ${address.origin}${address.pathname}`
          const noted = (text: string) =>
            Effect.flatMap(runLog.note(id, text), (kept) =>
              kept
                ? Effect.void
                : Effect.fail(
                    new OperationFailed({
                      message: TargetsMessages.text("writeNotLogged"),
                      reason: WRITE_NOT_LOGGED,
                    }),
                  ),
            )
          if (writes && run.grant.shadow) {
            yield* wouldDos.hold({
              run: id,
              session: null,
              door: "function",
              name: SECRET_REQUEST,
              preview: yield* card,
              at: yield* Clock.currentTimeMillis,
            })
            yield* noted(writeHeldLineOf(line, null))
            return {
              status: 204,
              headers: {},
              body: new Uint8Array(),
              sent: false,
            } satisfies SecretFetched
          }
          const always = vault.secrets.some(
            (one) => one.owner === MY_SECRETS && names.includes(one.name) && one.ask,
          )
          const reading = `${address.origin} ${[...names].sort().join(" ")}`
          const allowed = readsAllowed.get(id) ?? new Set<string>()
          const known = !writes && !always && allowed.has(reading)
          const asks = (verdict === "ask" || (writes && asked.everyWriteAsks === true)) && !known
          if (asks) {
            if (!(yield* askConfirm(id, yield* card, {}))) {
              return yield* new OperationCancelled({
                message: TargetsMessages.text("operationCancelled"),
              })
            }
            if (!writes) readsAllowed.set(id, allowed.add(reading))
          }
          if (writes) yield* noted(writeLineOf(line, null, !asks))
          const answer = yield* keeper.send(request(asks || known), body).pipe(
            Effect.tapError(() =>
              writes ? runLog.note(id, writeFailedLineOf(line, null)) : Effect.void,
            ),
            Effect.mapError(refused),
          )
          yield* markOutside(id)
          return { ...answer, sent: true } satisfies SecretFetched
        })

      /**
       * Records an event of mine for the body of the run `id` (`RunScope.record`). The chain it is
       * part of, its dry run and what it read outside are the run's, never what the body says.
       */
      const recordFor = (id: string, { name, inputs, once, trust, checkOnly }: EventRecord) =>
        Effect.gen(function* () {
          if (checkOnly === true) {
            const checked = yield* recorder.check({ name, inputs })
            yield* runLog.note(id, `event ${checked}: checked, not recorded: this is a test`)
            return { event: null, duplicate: false }
          }
          const run = yield* Effect.orDie(store.get(id))
          const { event, duplicate } = yield* recorder.record({
            name,
            inputs,
            ...(once === undefined ? {} : { key: `${id}:${once}` }),
            source: {
              owner: gate.ownerOfKind(run.subject.kind),
              ref: subjectKey(run.subject),
              href: `/runs/${id}`,
            },
            trust: lowestTrust([
              run.readOutside ? "outside" : "own",
              ...run.inputs.map((input) => input.trust),
              trust ?? "own",
            ]),
            scope: (yield* store.scopeOf(id)) ?? { run: id },
          })
          if (!duplicate) yield* runLog.note(id, `event ${event.name}`)
          return { event: event.id, duplicate }
        })

      /**
       * The plugins' stores, for the body of `id`: people outside wrote what they hold, so a read
       * that answers marks the run before its body has the answer, whatever it found.
       */
      const storesOf = (id: string): RunStores => {
        const marking = <A, E>(read: Effect.Effect<A, E>) => Effect.tap(read, () => markOutside(id))
        return {
          get: (kind, row) => marking(storeReads.get(kind, row)),
          rows: (query) => marking(storeReads.rows(query)),
          count: (query) => marking(storeReads.count(query)),
          // Neither marks the run: they read nothing, they only ask the plugins to read again.
          refresh: storeReads.refresh,
          refreshRow: storeReads.refreshRow,
        }
      }

      /** What each run this server launched was launched with, by its id, for `launchableOf`. */
      const launchedWith = new Map<string, Launchable>()

      /**
       * The launchable of `run`'s subject, for its outputs: the current one, or the one it was
       * launched with when the catalog no longer has it (a definition I tried, then left), else
       * the outputs the run kept when it was made (`Run.declared`), which a restart keeps too.
       */
      const launchableOf = (run: Run): Effect.Effect<RunOutputs | undefined> =>
        Effect.map(
          Stream.runHead(catalog.snapshot),
          (snapshot) =>
            (Option.isNone(snapshot) ? null : launchableIn(snapshot.value, run.subject)) ??
            launchedWith.get(run.id) ??
            (run.declared === null ? undefined : { outputs: run.declared }),
        )

      /** A declared output, checked: an unknown name or a wrong type is a bug of the kind. */
      const setOutput = (
        id: string,
        specs: ReadonlyArray<OutputSpec>,
        name: string,
        value: Value,
      ) =>
        Effect.gen(function* () {
          const spec = specs.find((it) => it.name === name)
          if (spec === undefined) {
            return yield* Effect.die(new Error(`The run ${id} has no output "${name}".`))
          }
          const { value: checked, unknown } = yield* readTargets(spec.type, value, catalog.parse)
          if (unknown.length > 0) {
            return yield* Effect.die(new Error(`The output "${name}" of ${id} names no target.`))
          }
          const wrong = checkValue(spec.type, checked)
          if (wrong !== null) {
            const place = issuePlace(name, wrong)
            return yield* Effect.die(
              new Error(`The output "${place}" of ${id} has a wrong type: ${issueWords(wrong)}`),
            )
          }
          const before = yield* Effect.orDie(store.get(id))
          if (outputsSize({ ...before.outputs, [name]: checked }) > OUTPUT_LIMITS.json) {
            return yield* Effect.die(new Error(`The outputs of ${id} are over their limit.`))
          }
          const produced = readsAsTarget(checked, spec.type) ? [checked] : []
          yield* update(id, (run, now) => ({
            ...run,
            outputs: { ...run.outputs, [name]: checked },
            produced: [
              ...run.produced,
              ...produced.filter(
                (ref) => !run.produced.some((it) => it.kind === ref.kind && it.id === ref.id),
              ),
            ],
            updatedAt: now,
          }))
        })

      /**
       * What a session opened for `run` gets: marked once the run read outside text (as it stands
       * now), the run's grant, and its mode within that grant and, when I am not behind it, my
       * default mode now (`openingMode`): no kind can forget it, and none can ask for more.
       */
      const boundsOf =
        (run: Run) =>
        (asked: PermissionMode | undefined): Effect.Effect<SessionBounds> =>
          Effect.gen(function* () {
            const marked = yield* store.get(run.id).pipe(
              Effect.map((current) => current.readOutside),
              Effect.orElseSucceed(() => run.readOutside),
            )
            const mine = (yield* preferences.get).sessions.permissionMode
            return {
              permissionMode: openingMode(run.grant, asked, mine),
              grant: run.grant,
              readOutside: marked,
            }
          })

      /** What the kind gets for one run. */
      /** Sets (or replaces, by id) the kind's wait `wait` on the run `id`, keeping its `since`. */
      const kindWait = (id: string, { id: wait, reason, forMe, until }: RunWait) =>
        Effect.gen(function* () {
          const at = yield* Clock.currentTimeMillis
          yield* update(id, (current, now) => {
            const held = current.waits.find((it) => it._tag === "Kind" && it.id === wait)
            const next: Wait = {
              _tag: "Kind",
              id: wait,
              since: held?.since ?? at,
              reason,
              forMe,
              until: until ?? null,
            }
            const waits =
              held === undefined
                ? [...current.waits, next]
                : current.waits.map((it) => (it === held ? next : it))
            return withWaits(current, waits, now)
          })
        })

      /** Takes the kind's wait `wait` away from the run `id`. */
      const kindUnwait = (id: string, wait: string) =>
        Effect.asVoid(
          update(id, (current, now) =>
            current.waits.some((it) => it._tag === "Kind" && it.id === wait)
              ? withWaits(
                  current,
                  current.waits.filter((it) => !(it._tag === "Kind" && it.id === wait)),
                  now,
                )
              : current,
          ),
        )

      /**
       * The run `id` waits until `at` (`RunScope.sleepUntil`): a wait of the kind that a restart
       * keeps, whose first `until` wins when the body calls again. It goes once the time came, never
       * in a finalizer: a body cut by a restart leaves the run `waiting`, for its `reattach`.
       */
      const sleepFor = (
        id: string,
        wait: { readonly id: string; readonly at: number; readonly reason: Text },
      ) =>
        Effect.gen(function* () {
          const current = yield* Effect.orDie(store.get(id))
          const held = current.waits.find((it) => it._tag === "Kind" && it.id === wait.id)
          const until = held?._tag === "Kind" && held.until !== null ? held.until : wait.at
          yield* kindWait(id, { id: wait.id, reason: wait.reason, forMe: false, until })
          const slept = yield* clock.sleepUntil(until)
          yield* kindUnwait(id, wait.id)
          return slept
        })

      /** What the session `id` cost in the runs that held it. */
      const costOfSession = (id: string) =>
        Effect.map(SubscriptionRef.get(store.runs), (runs) =>
          [...runs.values()]
            .filter((run) => run.sessions.includes(id))
            .reduce((sum, run) => sum + (run.usage?.costUsd ?? 0), 0),
        )

      const scopeOf = (
        run: Run,
        specs: ReadonlyArray<OutputSpec>,
        behind: RunScope["behind"],
      ): RunScope => ({
        run,
        behind,
        inputs: run.inputs,
        cwd: run.placement.path,
        openSession: (spec) =>
          Effect.gen(function* () {
            const worktree = worktreeOf(run)
            const {
              permissionMode,
              grant,
              readOutside: marked,
            } = yield* boundsOf(run)(spec.permissionMode)
            // A session I asked for ("New session") has no origin to show: I opened it.
            const mine = endsAtFirstMessage(run)
            // What a parent gives its child's sessions: its tools after the kind's, its
            // instructions after the kind's.
            const given = run.fromParent
            const tools = [...(spec.tools ?? []), ...(given?.tools ?? [])].filter(
              (tool, i, all) => all.indexOf(tool) === i,
            )
            const instructions = [spec.instructions, given?.instructions]
              .filter((it): it is string => it !== undefined && it.trim() !== "")
              .join("\n\n")
            const whole = new SessionSpec({
              ...spec,
              ...(permissionMode === undefined ? {} : { permissionMode }),
              ...(tools.length === 0 ? {} : { tools }),
              ...(instructions === "" ? {} : { instructions }),
              cwd: run.placement.path,
              run: run.id,
              action: subjectKey(run.subject),
              ...(mine
                ? {}
                : {
                    origin: new SessionOrigin({
                      plugin: CORE_SOURCE,
                      kind: "run",
                      href: `/runs/${run.id}`,
                    }),
                  }),
              ...(run.placement.workspace === null ? {} : { workspace: run.placement.workspace }),
              ...(worktree === undefined ? {} : { worktree }),
              ...(marked ? { readOutside: true } : {}),
              grant,
              // A child's sessions say nothing on their own: its parent's line covers them.
              ...(run.parent === null ? {} : { silent: true }),
              // A quiet rule launched it, or one that starts at a time, alone: a turn that ends
              // well says nothing, its summary waits in the session; a failure or a wait tells me.
              ...(endsInSilence(run) ? { quiet: true } : {}),
            })
            const continued = run.continues?.session
            const session =
              continued === undefined
                ? yield* sessions.create(whole)
                : yield* sessions.take(continued, whole, yield* costOfSession(continued))
            yield* update(run.id, (current, now) => ({
              ...current,
              sessions: [...current.sessions, session.id],
              updatedAt: now,
            }))
            return sessions.own(session.id)
          }),
        output: (name, value) => setOutput(run.id, specs, name, value),
        result: (result) =>
          Effect.asVoid(update(run.id, (current, now) => ({ ...current, result, updatedAt: now }))),
        waitForReply: (session, reason) =>
          Effect.gen(function* () {
            const since = yield* Clock.currentTimeMillis
            const wait: Wait = { _tag: "Reply", id: `reply:${session}`, since, session, reason }
            yield* update(run.id, (current, now) =>
              current.waits.some((it) => it.id === wait.id)
                ? current
                : withWaits(current, [...current.waits, wait], now),
            )
          }),
        wait: (wait) => kindWait(run.id, wait),
        unwait: (id) => kindUnwait(run.id, id),
        sleepUntil: (wait) => sleepFor(run.id, wait),
        addUsage: (usage) =>
          Effect.asVoid(
            update(run.id, (current, now) => ({
              ...current,
              usage: {
                costUsd: (current.usage?.costUsd ?? 0) + usage.costUsd,
                durationMs: (current.usage?.durationMs ?? 0) + usage.durationMs,
                turns: (current.usage?.turns ?? 0) + usage.turns,
              },
              updatedAt: now,
            })),
          ),
        limitReached: (limit) =>
          Effect.asVoid(update(run.id, (current, now) => ({ ...current, limit, updatedAt: now }))),
        log: (line) => runLog.append(run.id, `${line}\n`),
        produced: (target) => addProduced(run.id, [target]),
        page: (path) =>
          isDaivePage(path)
            ? Effect.asVoid(
                update(run.id, (current, now) => ({ ...current, page: path, updatedAt: now })),
              )
            : Effect.die(new Error(`not a page of Daive: ${path.slice(0, 80)}`)),
        now: (text) =>
          Effect.asVoid(
            update(run.id, (current, now) => ({ ...current, now: text, updatedAt: now })),
          ),
        call: (request) => call(run.id, request),
        fetch: (request) => fetchWith(run.id, request),
        record: (event) => recordFor(run.id, event),
        stores: storesOf(run.id),
        confirm: ({ preview, allow, deny }) =>
          Effect.map(askConfirm(run.id, preview, { allow, deny }), (allowed) =>
            allowed ? "allow" : "deny",
          ),
        markOutside: markOutside(run.id),
        ask: (ask) => askMe(run.id, ask),
        check: (spec) => checkOnce(run.id, spec, behind),
        children: {
          launch: (child) => launchChild(run.id, child),
          follow: (id) =>
            Stream.unwrap(
              Effect.map(Effect.option(childOf(run.id, id)), (found) =>
                Option.isNone(found)
                  ? Stream.empty
                  : SubscriptionRef.changes(store.runs).pipe(
                      Stream.map((runs) => runs.get(id)),
                      Stream.filter((it): it is Run => it !== undefined),
                      Stream.changesWith((a, b) => a === b),
                      Stream.takeUntil((it) => isEnded(it.status)),
                    ),
              ),
            ),
          stop: (id) => Effect.andThen(childOf(run.id, id), stop(id)),
          resume: (id) => Effect.andThen(childOf(run.id, id), Effect.asVoid(resume(id))),
          log: (id, last) =>
            Effect.flatMap(Effect.option(childOf(run.id, id)), (found) =>
              Option.isNone(found) ? Effect.succeed("") : runLog.tail(id, last),
            ),
        },
        // Its journal was read before the body was entered: a refusal now is a bug.
        steps: {
          all: Effect.orDie(runSteps.all(run.id)),
          put: (head) => Effect.orDie(runSteps.put(run.id, head)),
          values: (key, side, values) =>
            runSteps
              .values(run.id, key, side, values)
              .pipe(Effect.catchTag("Refused", (refused) => Effect.die(refused))),
          read: (key) => Effect.orDie(runSteps.valuesOf(run.id, key)),
          of: (other) => Effect.andThen(stepsMine(run.id, other), runSteps.all(other)),
          // A value another run read outside keeps its trust, and marks this run as it marked that one.
          valuesOf: (other, key) =>
            Effect.andThen(stepsMine(run.id, other), runSteps.valuesOf(other, key)).pipe(
              Effect.tap((values) =>
                [
                  ...Object.values(values.inputs ?? {}),
                  ...Object.values(values.outputs ?? {}),
                ].some((one) => one.trust === "outside")
                  ? markOutside(run.id)
                  : Effect.void,
              ),
            ),
        },
      })

      /** Whether the run `reader` may read the steps of `other`: its own, or one I am behind. */
      const stepsMine = (reader: string, other: string) =>
        Effect.flatMap(store.get(other), (found) =>
          found.id === reader || found.grant.behind === "me"
            ? Effect.void
            : Effect.fail(new Refused({ message: RunMessages.text("steps.notMine") })),
        )

      /** The run `id`, when it is a child of `parent`. */
      const childOf = (parent: string, id: string) =>
        Effect.flatMap(store.get(id), (child) =>
          child.parent === parent
            ? Effect.succeed(child)
            : Effect.fail(new Refused({ message: LaunchMessages.text("notAChild") })),
        )

      /**
       * The body of a run: its kind's `start`, `resume`, `reattach`, `cancel`, or `repair` with
       * `message`. `byPlugin`: a plugin's Resume entered it, with nobody behind it.
       */
      const body = (
        run: Run,
        entry: Entry,
        specs: ReadonlyArray<OutputSpec>,
        byPlugin = false,
        message = "",
      ) =>
        // In the gate of the plugin its kind is of: counted while it runs, so that the plugin is
        // not swapped under it; its kind looked up inside, the version that runs now.
        gate.within(
          gate.ownerOfKind(run.subject.kind),
          { kind: "run", label: run.subject.name, href: `/runs/${run.id}` },
          bodyNow(run, entry, specs, byPlugin, message),
        )

      /** The body of `body`, once in its kind's gate. */
      const bodyNow = (
        run: Run,
        entry: Entry,
        specs: ReadonlyArray<OutputSpec>,
        byPlugin: boolean,
        message: string,
      ) =>
        Effect.gen(function* () {
          const kind: ActionKind = yield* catalog
            .kindOf(run.subject)
            .pipe(Effect.mapError(() => new RunFailed({ message: RunMessages.text("kindGone") })))
          const repair = kind.repair
          const takeUp = kind.continue
          const continued = run.continues
          const enter =
            entry === "resume"
              ? kind.resume
              : entry === "reattach"
                ? kind.reattach
                : entry === "cancel"
                  ? kind.cancel
                  : entry === "repair"
                    ? repair === undefined
                      ? undefined
                      : (scope: RunScope) => repair(scope, message)
                    : continued === undefined
                      ? kind.start
                      : takeUp === undefined
                        ? undefined
                        : (scope: RunScope) => takeUp(scope, continued.message)
          if (enter === undefined) {
            return yield* new RunFailed({ message: RunMessages.text("notResumable") })
          }
          // A step journal this Daive cannot read fails the run, with why, before its body.
          const unreadable = yield* runSteps.broken(run.id)
          if (unreadable !== null) return yield* new RunFailed({ message: unreadable })
          // A plugin's Resume is never my gesture: nobody is behind the body it enters.
          const behind = byPlugin ? "nobody" : run.grant.behind
          // A session a plugin opens from the body, outside `openSession`, gets the run's bounds.
          yield* Effect.scoped(enter(scopeOf(run, specs, behind))).pipe(
            Effect.provideService(RunBody, {
              run: run.id,
              shadow: run.grant.shadow,
              bounds: boundsOf(run),
            }),
          )
        })

      /**
       * The end of a run whose body ended well, as it is without checks: `failed` when a required
       * output is missing, else `succeeded`, its output drawn with what its action says now.
       * `checked`, when given, is written in the same change.
       */
      const endedWell = (
        id: string,
        launchable: RunOutputs | undefined,
        checked?: Run["checked"],
      ) =>
        Effect.gen(function* () {
          const seen = yield* receipts.close(yield* store.get(id))
          return yield* update(id, (current, now) => {
            const specs = launchable?.outputs ?? []
            const missing = specs.find(
              (spec) => isRequired(spec) && (current.outputs[spec.name] ?? null) === null,
            )
            const marked = checked === undefined ? current : { ...current, checked }
            return sealed(
              current,
              missing === undefined
                ? {
                    ...moved(marked, "succeeded", now, { waits: [] }),
                    // What its output is drawn with, as its action says it now.
                    outputForm: drawnOutputOf(launchable, current.outputs),
                  }
                : failedWith(
                    marked,
                    RunMessages.text("outputMissing", { name: missing.name }),
                    now,
                  ),
              seen,
            )
          })
        })

      /**
       * What follows a body that ended well: its checks (`Run.checks`), when it has some, then its
       * end. None, or a required output missing: the end of `endedWell`. Claude declared the work
       * failed, or a dry run (its writes held, nothing to check): `skipped`, and the same end.
       * Then their admission (`admitChecks`): my no on its card is `skipped` too. Else `checking`
       * (the run stays `running`) and one round. A round that failed, of commands that really ran (`worthRepairing`),
       * gives the work back once (`ActionKind.repair`, unless `checks.repair` is `false`):
       * `repairAsked` is written before the message leaves, so that nothing, a restart or "Check
       * again" included, asks a second; then one more round, whatever the repair gave. The last
       * round decides: a command that did not pass fails the run, naming it; else the end of
       * `endedWell`, the round's state kept (`repaired` when it passed right after the repair).
       * Entered once the repair was asked (a repair resumed or reattached after a restart), it
       * goes straight to that round. "Check again" (`entry` `checks` on a failed run) never
       * repairs. Interrupted (Stop, Pause, a restart), `checked` stays as it was: the page reads
       * the run's status.
       */
      const checkPhase = (
        id: string,
        launchable: RunOutputs | undefined,
        behind: Behind,
        entry: Entry,
        byPlugin: boolean,
      ) =>
        Effect.gen(function* () {
          const current = yield* store.get(id)
          const declared = current.checks
          if (declared === null) return yield* endedWell(id, launchable)
          const repairAsked = current.checked?.repairAsked ?? false
          if (!repairAsked) {
            const missing = (launchable?.outputs ?? []).some(
              (spec) => isRequired(spec) && (current.outputs[spec.name] ?? null) === null,
            )
            if (missing) return yield* endedWell(id, launchable)
            const skipped = (why: Text) =>
              endedWell(id, launchable, { state: "skipped", why, current: null, repairAsked })
            if (current.result?.verdict === "failed") {
              return yield* skipped(ChecksMessages.text("why.declaredFailed"))
            }
            if (current.grant.shadow) return yield* skipped(ChecksMessages.text("why.dryRun"))
          }
          // Judged again at each entry: a restart forgets a yes that held for this run alone.
          if (!(yield* admitChecks(id, declared, behind))) {
            return yield* endedWell(id, launchable, {
              state: "skipped",
              why: ChecksMessages.text("why.byMe"),
              current: null,
              repairAsked,
            })
          }
          // "Check again" on a run its checks failed relaunches the commands, never Claude.
          const mayRepair =
            !repairAsked && !(entry === "checks" && current.checked?.state === "failed")
          const kept = yield* checks.kept(id)
          // The round to come follows the repair at once: no round ended since it was asked.
          let afterRepair =
            kept?.repair !== null &&
            kept?.repair !== undefined &&
            (kept.rounds.at(-1)?.n ?? 0) === kept.repair.afterRound
          let round = yield* checkRound(id, declared, repairAsked)
          if (
            round.state === "failed" &&
            mayRepair &&
            declared.repair !== false &&
            worthRepairing(round)
          ) {
            const kind = yield* Effect.option(catalog.kindOf(current.subject))
            if (Option.isSome(kind) && kind.value.repair !== undefined) {
              const repaired = yield* repairOnce(id, round, byPlugin)
              if (repaired === "stopped") return
              afterRepair = true
              round = yield* checkRound(id, declared, true)
            }
          }
          const asked = (yield* store.get(id)).checked?.repairAsked ?? false
          if (round.state === "failed") {
            const names = failedNamesOf(round).join(", ")
            const seen = yield* receipts.close(yield* store.get(id))
            yield* update(id, (now, at) =>
              sealed(
                now,
                failedWith(
                  {
                    ...now,
                    checked: { state: "failed", why: null, current: null, repairAsked: asked },
                  },
                  ChecksMessages.text("runFailed", { names }),
                  at,
                ),
                seen,
              ),
            )
            return
          }
          yield* endedWell(id, launchable, {
            state: checkedStateOf(round, afterRepair),
            why: null,
            current: null,
            repairAsked: asked,
          })
        })

      /** Whether a session of the run `run`, or of a step below it, is in `auto` now. */
      const autoIn = (run: Run) =>
        Effect.gen(function* () {
          const all = [...(yield* SubscriptionRef.get(store.runs)).values()]
          const tree = new Set([run.id])
          let grew = true
          while (grew) {
            grew = false
            for (const it of all) {
              if (it.parent !== null && tree.has(it.parent) && !tree.has(it.id)) {
                tree.add(it.id)
                grew = true
              }
            }
          }
          const ids = new Set([
            ...run.sessions,
            ...all.filter((it) => tree.has(it.id)).flatMap((it) => it.sessions),
          ])
          // A session gone counts as one not in `auto`.
          return (yield* sessions.list).some(
            (session) => ids.has(session.id) && session.permissionMode === "auto",
          )
        })

      /** The card that asks before the checks `commands` run: why, then the commands. */
      const checksPreview = (
        why: "outside" | "unapproved",
        commands: ReadonlyArray<string>,
      ): OperationPreview => {
        const longest = Math.max(
          2,
          ...commands.flatMap((command) => (command.match(/`+/g) ?? []).map((run) => run.length)),
        )
        const fence = "`".repeat(longest + 1)
        return {
          operation: "core.checks",
          label: ChecksMessages.text(why === "outside" ? "card.outside" : "card.unapproved"),
          target: null,
          text: `${fence}sh\n${commands.join("\n")}\n${fence}`,
          facts: [],
        }
      }

      /**
       * Whether the checks `declared` of the run `id` run now (`checkAdmissionOf`), its body given
       * `behind`: they run, approved for its workspace when my launch is behind them; or a card
       * (its checks `checking` meanwhile, so that the page says they wait for me) asks me, my yes
       * approving them for its workspace when I never had, and holding for this run alone after
       * text written by others. `false`: I said no. `marking` (the checks phase) says in the run's
       * `checked` that they wait for me; a check of the body (`RunScope.check`) leaves `checked`
       * `null`, as its body has not ended.
       */
      const admitChecks = (
        id: string,
        declared: NonNullable<Run["checks"]>,
        behind: Behind,
        marking = true,
      ) =>
        Effect.gen(function* () {
          const run = yield* store.get(id)
          const workspace = run.placement.workspace
          const commands = declared.commands.map((command) => command.run)
          // Approved by workspace: in none, each time is asked for.
          const approve =
            workspace === null ? Effect.void : checkApprovals.approve(workspace, commands)
          const admission = checkAdmissionOf({
            behind,
            gesture: run.grant.gesture,
            step: run.parent !== null,
            readOutside: run.readOutside,
            auto: yield* autoIn(run),
            approved: workspace !== null && (yield* checkApprovals.approved(workspace, commands)),
          })
          if (admission._tag === "run") {
            if (admission.record) yield* approve
            return true
          }
          if (marking) {
            yield* update(id, (now, at) => ({
              ...now,
              checked: {
                state: "checking",
                why: null,
                current: null,
                repairAsked: now.checked?.repairAsked ?? false,
              },
              updatedAt: at,
            }))
          }
          const yes = yield* askConfirm(id, checksPreview(admission.why, commands), {
            allow: ChecksMessages.text("card.allow"),
            deny: ChecksMessages.text("card.deny"),
          })
          if (yes && admission.why === "unapproved") yield* approve
          return yes
        })

      /**
       * One round of `spec` for the body of the run `id` (`RunScope.check`), `behind` being who is
       * behind what the body was given: judged again at each call (`admitChecks`, a yes after
       * text from outside holds for this call alone), then run once (`Checks.once`), nothing
       * kept. `null`: I said no, or it is a dry run, which has nothing to check. Commands that are
       * not valid die: a bug of the kind.
       */
      const checkOnce = (id: string, spec: NonNullable<Run["checks"]>, behind: Behind) =>
        Effect.gen(function* () {
          const invalid = checksIssues(spec)
          if (invalid.length > 0) {
            return yield* Effect.die(
              new Error(
                `checks of a body are not valid: ${invalid.map((it) => it.code).join(", ")}`,
              ),
            )
          }
          if ((yield* Effect.orDie(store.get(id))).grant.shadow) return null
          if (!(yield* admitChecks(id, spec, behind, false))) return null
          return yield* checks.once(yield* Effect.orDie(store.get(id)), spec)
        }).pipe(Effect.orDie)

      /** One round of `declared` on the run `id`, its checks marked `checking` first. */
      const checkRound = (id: string, declared: NonNullable<Run["checks"]>, repairAsked: boolean) =>
        Effect.gen(function* () {
          const checking = yield* update(id, (now, at) => ({
            ...now,
            checked: { state: "checking", why: null, current: null, repairAsked },
            updatedAt: at,
          }))
          return yield* checks.round(checking, declared)
        })

      /**
       * The one repair of the run `id` after `round` failed: `repairAsked` written, and the repair
       * kept, before its kind's `repair` gets the message. Its failure is kept as why it did not
       * finish, and the checks go on (`done`). Interrupted by Stop or Pause: `stopped`; its kind
       * said it cannot go on (`RunInterrupted`): the run is `interrupted`, `stopped` too.
       */
      const repairOnce = (id: string, round: CheckRound, byPlugin: boolean) =>
        Effect.gen(function* () {
          const run = yield* update(id, (now, at) => ({
            ...now,
            checked: { state: "repairing", why: null, current: null, repairAsked: true },
            updatedAt: at,
          }))
          const at = yield* Clock.currentTimeMillis
          const failed = failedNamesOf(round)
          yield* checks.noteRepair(id, () => ({
            at,
            afterRound: round.n,
            session: run.sessions[0] ?? null,
            failed: [...failed],
            error: null,
            changed: null,
          }))
          yield* runLog.note(id, `repair: Claude got what ${failed.join(", ")} printed`)
          const specs = (yield* launchableOf(run))?.outputs ?? []
          const ended = yield* Effect.exit(
            body(run, "repair", specs, byPlugin, repairMessage(round)),
          )
          if (Exit.isSuccess(ended)) return "done" as const
          if (Cause.hasInterruptsOnly(ended.cause)) return "stopped" as const
          const failure = Option.getOrUndefined(Exit.findErrorOption(ended))
          const reason =
            failure?.message ??
            RunMessages.text("unexpected", {
              reason: Cause.pretty(ended.cause).split("\n")[0] ?? "",
            })
          if (failure?._tag === "RunInterrupted") {
            const seen = yield* receipts.close(yield* store.get(id))
            yield* update(id, (now, at) =>
              sealed(now, moved(now, "interrupted", at, { waits: [], error: reason }), seen),
            )
            return "stopped" as const
          }
          yield* repairFailed(id, reason)
          return "done" as const
        })

      /** Keeps why the one repair of the run `id` did not finish. */
      const repairFailed = (id: string, reason: Text) =>
        checks.noteRepair(id, (repair) => (repair === null ? null : { ...repair, error: reason }))

      /** Runs `id` from where it stands to its end. */
      const execute = (id: string, entry: Entry, byPlugin = false) =>
        Effect.gen(function* () {
          let run = yield* store.get(id)
          const launchable = yield* launchableOf(run)
          const specs = launchable?.outputs ?? []
          if (entry === "start") {
            run = yield* update(id, (current, now) =>
              current.status === "preparing" ? current : moved(current, "preparing", now),
            )
            // Its worktree prepared as the body will run: a plugin's Resume brings none of my
            // secrets in.
            const placed = yield* Effect.exit(
              run.placement.workspace === null
                ? Effect.map(store.folder(id), (path) => ({ ...OUTSIDE_WORKSPACES, path }))
                : workspaces.place(run.placement.workspace, run.placement.checkout, {
                    behind: byPlugin ? "nobody" : run.grant.behind,
                    run: id,
                    note: (line) => runLog.note(id, line),
                    print: (chunk) => runLog.append(id, chunk),
                  }),
            )
            if (Exit.isFailure(placed)) {
              const error = Option.getOrUndefined(Exit.findErrorOption(placed))
              yield* update(id, (current, now) =>
                failedWith(
                  current,
                  error?.message ?? RunMessages.text("unexpected", { reason: "place" }),
                  now,
                ),
              )
              return
            }
            // Where its folder stands as it begins, so that its end counts what changed since. A
            // folder of its own is in no repository, whatever holds the home.
            const base =
              endsAtFirstMessage(run) || placed.value.workspace === null
                ? null
                : yield* receipts.begin(placed.value.path)
            // Its real placement; marked once it read outside text: a marked parent's child, an
            // input written outside.
            run = yield* update(id, (current, now) => {
              const next = moved(current, "running", now, { placement: placed.value })
              return next === current
                ? current
                : {
                    ...next,
                    base,
                    readOutside:
                      next.readOutside || next.inputs.some((input) => input.trust === "outside"),
                  }
            })
          } else if (entry === "resume") {
            run = yield* update(id, (current, now) =>
              moved(current, "running", now, { error: null }),
            )
          }
          // A plugin's Resume is never my gesture: nobody is behind what it enters.
          const behind = byPlugin ? "nobody" : run.grant.behind
          if (entry === "checks") {
            yield* checkPhase(id, launchable, behind, entry, byPlugin)
          } else {
            // A repair resumed or followed again after a restart: its body is the repair's.
            const repairing = run.checked?.state === "repairing"
            const ended = yield* Effect.exit(body(run, entry, specs, byPlugin))
            if (Exit.isFailure(ended)) {
              if (Cause.hasInterruptsOnly(ended.cause)) return
              const failure = Option.getOrUndefined(Exit.findErrorOption(ended))
              // A defect: the record keeps its first line, the log its whole cause; both scrubbed
              // (the record by the store).
              if (failure === undefined) {
                yield* Effect.logError("A run died on a defect", yield* loggable(ended.cause))
              }
              const reason =
                failure?.message ??
                RunMessages.text("unexpected", {
                  reason: Cause.pretty(ended.cause).split("\n")[0] ?? "",
                })
              if (repairing && failure?._tag !== "RunInterrupted") {
                // The repair did not finish: kept as why, and its checks decide all the same.
                yield* repairFailed(id, reason)
                yield* checkPhase(id, launchable, behind, entry, byPlugin)
              } else {
                const seen = yield* receipts.close(yield* store.get(id))
                yield* update(id, (current, now) =>
                  sealed(
                    current,
                    failure?._tag === "RunInterrupted"
                      ? moved(current, "interrupted", now, { waits: [], error: reason })
                      : failedWith(current, reason, now),
                    seen,
                  ),
                )
              }
            } else {
              yield* checkPhase(id, launchable, behind, entry, byPlugin)
            }
          }
          const done = yield* store.get(id)
          yield* Effect.annotateCurrentSpan("run.status", done.status)
          yield* catalog.refresh([...targetRefsOf(done), ...done.produced])
        }).pipe(
          Effect.ensuring(
            Effect.andThen(
              store.untrack(id),
              Effect.sync(() => readsAllowed.delete(id)),
            ),
          ),
          Effect.annotateLogs({ owner: "core.runs", run: id }),
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.void
              : Effect.flatMap(loggable(cause), (scrubbed) =>
                  Effect.logError("A run ended on a defect", scrubbed),
                ),
          ),
        )

      /**
       * The kind's abandon path, from where the abandon left the run (`running`, abandoning) to
       * its end: `cancelled` whatever the path did, its failure as the run's `error`. Interrupted
       * (a second Stop or Abandon), it leaves the end to whoever interrupted it.
       */
      const cancelPath = (id: string) =>
        Effect.gen(function* () {
          const run = yield* store.get(id)
          const specs = (yield* launchableOf(run))?.outputs ?? []
          const ended = yield* Effect.exit(body(run, "cancel", specs))
          if (Exit.isFailure(ended) && Cause.hasInterruptsOnly(ended.cause)) return
          let error = RunMessages.text("abandoned")
          if (Exit.isFailure(ended)) {
            const failure = Option.getOrUndefined(Exit.findErrorOption(ended))
            error =
              failure?.message ??
              RunMessages.text("unexpected", {
                reason: Cause.pretty(ended.cause).split("\n")[0] ?? "",
              })
            yield* Effect.logWarning(
              "The abandon path of a run failed",
              id,
              yield* loggable(ended.cause),
            )
          }
          const seen = yield* receipts.close(yield* store.get(id))
          yield* update(id, (current, now) =>
            sealed(
              current,
              moved(current, "cancelled", now, { waits: [], error, abandoning: false }),
              seen,
            ),
          )
          const done = yield* store.get(id)
          yield* catalog.refresh([...targetRefsOf(done), ...done.produced])
        }).pipe(
          Effect.ensuring(
            Effect.andThen(
              store.untrack(id),
              Effect.sync(() => readsAllowed.delete(id)),
            ),
          ),
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.void
              : Effect.flatMap(loggable(cause), (scrubbed) =>
                  Effect.logError("An abandon ended on a defect", scrubbed),
                ),
          ),
        )

      /** Starts `execute` in the layer's scope: it outlives the RPC that asked for it. */
      const fork = (id: string, entry: Entry, byPlugin = false) =>
        Effect.gen(function* () {
          const fiber = yield* Effect.forkIn(
            (entry === "cancel" ? cancelPath(id) : execute(id, entry, byPlugin)).pipe(
              // The run's own span, a child of what launched it: its id ties a trace to the run.
              Effect.withSpan(RUN_SPAN, {
                attributes: { [RUN_ATTRIBUTE]: id, "run.entry": entry },
              }),
            ),
            layerScope,
          )
          yield* store.track(id, fiber)
        })

      // The operations' tools read a run's targets, and link what a write created to it. Who is
      // behind a session they read on the session's own grant.
      yield* operations.useRuns({
        factsOf: (id) =>
          Effect.map(SubscriptionRef.get(store.runs), (runs) => {
            const run = runs.get(id)
            return run === undefined ? null : { targets: run.targets }
          }),
        // An id that names no run any more (purged under its session) is no failure, nor a defect.
        produced: (id, targets) => Effect.ignore(producedOn(id, targets)),
      })

      // What a restart cut. `waiting` runs wait for their kind's plugin to say whether it can
      // follow them again. An abandon a restart cut ends the run `cancelled`; its path is never
      // followed again (it may have been part way through a write).
      const kept = [...(yield* SubscriptionRef.get(store.runs)).values()]
      /**
       * Stops the turns of `run`'s sessions that wait for Claude's usage limit, or that one resumed
       * before the run was given up (its kind's plugin never came back): the restart left nothing
       * to go on for, and nobody spends for a run that is no more.
       */
      const stopPausedOf = (run: Run) =>
        Effect.gen(function* () {
          for (const session of yield* sessions.list) {
            if (!run.sessions.includes(session.id) || !isUnderWay(session.status)) continue
            yield* Effect.ignore(sessions.interrupt(session.id))
          }
        })
      /**
       * The queued steps of `parent`, which a restart cut: cut with it (`interrupted`), since its
       * body that would follow them is gone. A step of a run that goes on stays in the queue: a
       * root's own, and the step of a `waiting` parent whose kind says it can be followed again
       * (`reattach`), which takes it back by its `step` (`ChildLaunch.once`) and follows it.
       */
      const cutStepsOf = (parent: string) =>
        Effect.gen(function* () {
          const all = yield* SubscriptionRef.get(store.runs)
          for (const step of all.values()) {
            if (step.parent !== parent || step.status !== "queued") continue
            yield* update(step.id, (current, now) =>
              moved(current, "interrupted", now, {
                waits: [],
                error: RunMessages.text("interruptedByRestart"),
              }),
            )
          }
        })
      /** A session's tool launched it to answer a call, which the restart cut: nobody reads its end. */
      const answersCall = ({ launchedBy, status }: Run): boolean =>
        launchedBy._tag === "Session" &&
        launchedBy.tool !== undefined &&
        (status === "queued" || status === "waiting")
      // The queue survives: a `queued` run stays, with its rank and my go-ahead.
      for (const run of kept) {
        if (run.abandoning && isLive(run.status)) {
          yield* update(run.id, (current, now) =>
            moved(current, "cancelled", now, {
              waits: [],
              error: RunMessages.text("abandonCutByRestart"),
            }),
          )
          yield* cutStepsOf(run.id)
        } else if (run.status === "preparing" || run.status === "running" || answersCall(run)) {
          yield* update(run.id, (current, now) =>
            moved(current, "interrupted", now, {
              waits: [],
              error: RunMessages.text("interruptedByRestart"),
            }),
          )
          yield* stopPausedOf(run)
          yield* cutStepsOf(run.id)
        }
      }
      for (const run of kept.filter(
        (it) => it.status === "waiting" && !it.abandoning && !answersCall(it),
      )) {
        yield* Effect.forkIn(
          Effect.gen(function* () {
            const kind = yield* catalog.snapshot.pipe(
              Stream.filter((snapshot) =>
                snapshot.actionKinds.some((it) => it.kind === run.subject.kind),
              ),
              Stream.runHead,
              Effect.timeoutOption(REATTACH_WAIT),
              Effect.flatMap(() => Effect.option(catalog.kindOf(run.subject))),
            )
            // Its checks' card: never its kind's conversation, which had ended. Its check phase
            // asks again.
            const checksAsked = run.checked?.state === "checking"
            if (Option.isSome(kind) && checksAsked) {
              yield* update(run.id, (current, now) =>
                withWaits(
                  current,
                  current.waits.filter((wait) => wait._tag !== "Confirm"),
                  now,
                ),
              )
              return yield* fork(run.id, "checks")
            }
            if (Option.isSome(kind) && kind.value.reattach !== undefined) {
              // A confirmation is the body's, which a restart cut: the body asks again.
              yield* update(run.id, (current, now) =>
                withWaits(
                  current,
                  current.waits.filter((wait) => wait._tag !== "Confirm"),
                  now,
                ),
              )
              return yield* fork(run.id, "reattach")
            }
            yield* update(run.id, (current, now) =>
              moved(current, "interrupted", now, {
                waits: [],
                error: RunMessages.text("interruptedByRestart"),
              }),
            )
            yield* stopPausedOf(run)
            yield* cutStepsOf(run.id)
          }),
          layerScope,
        )
      }

      // The waits of live runs follow their sessions' pending requests and paused turns; a message
      // sent to a session clears the `Reply` waits on it; a kind's own waits stay; a marked session
      // marks its run.
      yield* Effect.forkIn(
        Stream.runForEach(sessions.changes, (held) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const runs = [...(yield* SubscriptionRef.get(store.runs)).values()]
            for (const run of runs.filter((it) => isLive(it.status) && it.sessions.length > 0)) {
              const linked = held.filter((session) => run.sessions.includes(session.id))
              const fromSessions: ReadonlyArray<Wait> = linked.flatMap((session) => {
                const requests = session.pending.map((request): Wait => {
                  const id = `${session.id}:${request.id}`
                  const since = run.waits.find((wait) => wait.id === id)?.since ?? now
                  return { _tag: "Session", id, since, session: session.id, request: request.id }
                })
                // A turn paused for Claude's usage limit: the run waits, without asking me.
                const pause = session.pause ?? null
                return pause === null
                  ? requests
                  : [
                      ...requests,
                      {
                        _tag: "Limit",
                        id: `limit:${session.id}`,
                        since: pause.since,
                        session: session.id,
                        until: pause.until,
                      },
                    ]
              })
              const sessionsRead = linked.some((session) => session.readOutside)
              // From the run as it is in the update: a mark another change put meanwhile stays.
              yield* update(run.id, (current, at) =>
                followingSessions(current, fromSessions, sessionsRead, at),
              )
            }
          }),
        ),
        layerScope,
      )
      yield* Effect.forkIn(
        Stream.runForEach(sessions.events, ({ sessionId, entry }) =>
          entry.event._tag !== "UserMessage"
            ? Effect.void
            : Effect.gen(function* () {
                const runs = [...(yield* SubscriptionRef.get(store.runs)).values()]
                for (const run of runs) {
                  if (!run.waits.some((w) => w._tag === "Reply" && w.session === sessionId))
                    continue
                  yield* update(run.id, (current, now) =>
                    withWaits(
                      current,
                      current.waits.filter((w) => !(w._tag === "Reply" && w.session === sessionId)),
                      now,
                    ),
                  )
                }
              }),
        ),
        layerScope,
      )

      /**
       * A new run, written `queued`: what I want of it (`Hold`, its rank among the queued roots,
       * a step at its root's), what it takes while its family lives (`Claims`). The queue's `Gate`
       * starts it. Refused when the same `exclusive` action already waits in the queue on the same
       * target (a double click). The run of a rule's firing has an id of the rule and the event: a
       * firing launched twice gives the run it made. Under `oneAtATime`.
       */
      /**
       * The run `made` would be among the runs `held`, at `now`, not kept yet: its `Hold`, its
       * `Claims`, and the ranks of other queued roots to write again (no number was left between
       * two); `again`, the run a rule's firing already made. Refused for a double (`Need.Busy`).
       */
      const draft = (made: Made, held: ReadonlyMap<string, Run>, now: number) =>
        Effect.gen(function* () {
          const { request, by, launchable } = made
          // A dry run I launch on an event a rule fired on, or may fire on ("Dry run on this"), is
          // never the run of its firing: a firing of that event finds its own, never mine.
          const ofFiring = by._tag === "Rule" && !(by.released === true && request.shadow === true)
          const id = ofFiring ? ruleRunIdOf(by.rule, by.event) : `run-${randomUUID()}`
          const again = held.get(id)
          if (again !== undefined) return { _tag: "Again", run: again } as const
          // A dry run I asked for, or a step of one: only of a kind that says it can.
          const grant: Grant =
            request.shadow === true ? { ...made.grant, shadow: true } : made.grant
          if (grant.shadow && !(yield* dryRunsOf(launchable.subject))) {
            return yield* refusedLaunch(
              [],
              made.parent === undefined
                ? LaunchMessages.text("dryRunRefused")
                : LaunchMessages.text("dryRunStepRefused", {
                    action: subjectKey(launchable.subject),
                  }),
            )
          }
          const targets = targetsBy(made.role, made.targets)
          const claims = claimsOf(
            launchable,
            made.placement,
            targets,
            yield* opensSession(launchable.subject),
          )
          if (claims.target !== null) {
            const twin = [...held.values()].find(
              (run) => run.status === "queued" && run.claims.target === claims.target,
            )
            const target = targets[made.role]?.[0]
            if (twin !== undefined && target !== undefined) {
              return yield* refusedLaunch(
                [{ _tag: "Busy", run: twin.id, target }],
                LaunchMessages.text("busy", { target: target.label }),
              )
            }
          }
          const parent = made.parent
          const alone = parent === undefined && made.grant.behind !== "me"
          const gateRuns = [...held.values()].map((run) => gateRunOf(run, false))
          const queue = queuedRootsOf(gateRuns)
          /** Ranks of other queued roots to write again: no number was left between two. */
          let renumbered: ReadonlyMap<string, number> = new Map()
          let rank = now
          if (parent === undefined) {
            // Last of the queue as it is, so that it is moved where a new one goes.
            const self: GateRun = {
              id,
              parent: null,
              kind: launchable.subject.kind,
              subject: subjectKey(launchable.subject),
              status: "queued",
              createdAt: Number.MAX_SAFE_INTEGER,
              startedAt: null,
              updatedAt: now,
              alone,
              claims,
              hold: null,
            }
            const ranks = ranksFor([...queue, self], [id], placeOfNew(queue, alone))
            rank = ranks?.get(id) ?? now
            renumbered = new Map([...(ranks ?? [])].filter(([one]) => one !== id))
          } else {
            const root = rootOf(held, parent.id) ?? parent
            rank = root.hold?.rank ?? root.createdAt
          }
          const asks = parent === undefined ? (made.approval ?? null) : null
          const hold: Hold = {
            since: now,
            rank,
            notBefore: parent === undefined ? (made.notBefore ?? null) : null,
            approval: asks !== null,
            tries: 0,
            note: asks,
            changes: [],
          }
          const run: Run = {
            id,
            subject: launchable.subject,
            digest: launchable.digest,
            label: launchable.label,
            targets,
            placement: made.placement,
            launchedBy: by,
            parent: made.parent?.id ?? (by._tag === "Run" ? by.run : null),
            grant,
            paused: false,
            abandoning: false,
            sessions: [],
            status: "queued",
            waits: [],
            // It waits for me while it waits for my go-ahead.
            waitingForMe: hold.approval,
            // A child of a parent marked `readOutside` starts marked, and so does a rule's run on
            // an event someone else wrote.
            readOutside: (made.parent?.readOutside ?? false) || made.readOutside === true,
            result: null,
            produced: [],
            error: null,
            exit: null,
            limit: null,
            usage: null,
            hold,
            claims,
            group: null,
            tell: made.tell ?? null,
            checked: null,
            now: null,
            createdAt: now,
            startedAt: null,
            endedAt: null,
            updatedAt: now,
            request,
            inputs: made.inputs,
            outputs: {},
            fromParent: made.fromParent,
            ...(made.continues === undefined ? {} : { continues: made.continues }),
            page: null,
            outputForm: null,
            receipt: null,
            base: null,
            changed: null,
            // Its action's checks as they are now: a resumed run keeps its own.
            checks: launchable.checks ?? null,
            // Its outputs as declared now: checked still when the definition is gone.
            declared: launchable.outputs,
          }
          return { _tag: "New", run, renumbered } as const
        })

      /** The ranks of queued roots written again, as a new run's draft asked. */
      const renumber = (ranks: ReadonlyMap<string, number>) =>
        Effect.forEach(
          ranks,
          ([other, rank]) =>
            Effect.ignore(
              store.update(other, (current, at) =>
                current.status === "queued" && current.hold !== null
                  ? withHold(current, { ...current.hold, rank }, at)
                  : current,
              ),
            ),
          { discard: true },
        )

      /** The launchable of each run kept now; those of the runs purged since go. */
      const remember = (
        launched: ReadonlyArray<{ readonly id: string; readonly with: Launchable }>,
      ) =>
        Effect.gen(function* () {
          const kept = yield* SubscriptionRef.get(store.runs)
          for (const one of launchedWith.keys()) if (!kept.has(one)) launchedWith.delete(one)
          for (const one of launched) launchedWith.set(one.id, one.with)
        })

      /**
       * A new run, written `queued`: what I want of it (`Hold`, its rank among the queued roots,
       * a step at its root's), what it takes while its family lives (`Claims`). The queue's `Gate`
       * starts it. Refused when the same `exclusive` action already waits in the queue on the same
       * target (a double click). The run of a rule's firing has an id of the rule and the event: a
       * firing launched twice gives the run it made. Under `oneAtATime`.
       */
      const create = (made: Made) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const drafted = yield* draft(made, yield* SubscriptionRef.get(store.runs), now)
          if (drafted._tag === "Again") return drafted.run
          const run = yield* store.put(drafted.run)
          yield* renumber(drafted.renumbered)
          yield* remember([{ id: run.id, with: made.launchable }])
          return run
        })

      /**
       * A batch's runs, each drafted among the runs as they are and those of the batch before it
       * (queued one after the other; a double within the batch refused), labelled `group`, then
       * kept at once (`putMany`). Gives, for each of `all`, its run or why it was refused. Under
       * `oneAtATime`.
       */
      const createMany = (all: ReadonlyArray<Made>, group: string | null, strict = false) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const held = new Map(yield* SubscriptionRef.get(store.runs))
          const fresh: Array<{ readonly id: string; readonly with: Launchable }> = []
          const ranks = new Map<string, number>()
          const outcomes: Array<Result.Result<string, LaunchRefused>> = []
          for (const made of all) {
            const drafted = yield* Effect.result(draft(made, held, now))
            if (Result.isFailure(drafted)) {
              // All or nothing: one refused, none is kept.
              if (strict) return yield* drafted.failure
              outcomes.push(Result.fail(drafted.failure))
              continue
            }
            const { success } = drafted
            if (success._tag === "Again") {
              outcomes.push(Result.succeed(success.run.id))
              continue
            }
            held.set(success.run.id, { ...success.run, group })
            fresh.push({ id: success.run.id, with: made.launchable })
            outcomes.push(Result.succeed(success.run.id))
            for (const [other, rank] of success.renumbered) {
              const current = held.get(other)
              if (current?.status === "queued" && current.hold !== null) {
                held.set(other, withHold(current, { ...current.hold, rank }, now))
              }
              if (!fresh.some((one) => one.id === other)) ranks.set(other, rank)
            }
          }
          const made = fresh.flatMap((one) => {
            const run = held.get(one.id)
            return run === undefined ? [] : [run]
          })
          const kept = yield* store.putMany(made)
          yield* renumber(ranks)
          yield* remember(fresh)
          return { outcomes, kept }
        })

      /**
       * One write of a launch at a time, from the check of its double to its record kept: two
       * launches at the same moment (a double click, a rule firing as I launch) never both find the
       * queue without the other. Plans are made before, outside: a slow read of a forge holds no
       * other launch.
       */
      const launching = yield* Semaphore.make(1)
      const oneAtATime = launching.withPermits(1)

      /**
       * The place of the run `request` adopts (`Reuse.adopt`), when it is kept: where it runs.
       * `undefined` for one that worked in no workspace.
       */
      const adoptedFor = (request: LaunchRequest) =>
        Effect.gen(function* () {
          const id = adoptedRunOf(request.reuse)
          if (id === null) return undefined
          const run = Option.getOrUndefined(yield* Effect.option(store.get(id)))
          return run === undefined || run.placement.workspace === null
            ? undefined
            : adoptedPlaceOf(run.placement)
        })

      /**
       * The runs `request.reuse` names, checked before it is planned: refused unless I launch it
       * (`reuseNotMine`), and `reuseGone` when one of them is not kept, has not ended, or its
       * folder is gone. Its workspace is checked once the plan says which (`planned`).
       */
      const reusedFor = (request: LaunchRequest, by: LaunchedBy["_tag"]) =>
        Effect.gen(function* () {
          const reuse = request.reuse ?? null
          if (reuse === null) return []
          if (by !== "Me") return yield* refusedLaunch([], LaunchMessages.text("reuseNotMine"))
          const runs: Array<Run> = []
          for (const id of reusedRunsOf(reuse)) {
            const run = Option.getOrUndefined(yield* Effect.option(store.get(id)))
            const there =
              run !== undefined &&
              isEnded(run.status) &&
              (yield* fs.exists(run.placement.path).pipe(Effect.orElseSucceed(() => false)))
            if (run === undefined || !there) {
              return yield* refusedLaunch([], LaunchMessages.text("reuseGone"))
            }
            runs.push(run)
          }
          return runs
        })

      /**
       * `request` planned for a launch by `by`: refused with what its plan needs, or when it is of
       * an action its kind does not list and it is not I who launch it, or when what it reuses is
       * not mine to reuse or is gone (`reusedFor`). `ancestors`: the runs above a step (for
       * `Need.Busy`), none for a root.
       */
      const planned = (
        request: LaunchRequest,
        by: LaunchedBy["_tag"],
        ancestors: ReadonlyArray<Run>,
      ) =>
        Effect.gen(function* () {
          const reused = yield* reusedFor(request, by)
          // Launched from a session: `Here` is its folder.
          const from =
            request.session === undefined
              ? undefined
              : Option.getOrUndefined(yield* Effect.option(sessions.get(request.session)))
          const { plan, launchable, unlisted, targets } = yield* planner.prepare(
            request,
            undefined,
            ancestors,
            from === undefined ? undefined : hereOf(from),
            yield* adoptedFor(request),
          )
          if (unlisted && by !== "Me") {
            return yield* refusedLaunch([], LaunchMessages.text("unlistedAction"))
          }
          if (launchable === null || plan.needs.length > 0) {
            return yield* refusedLaunch(plan.needs, refusalOf(plan.needs, launchable !== null))
          }
          if (plan.placement === null || plan.role === null) {
            return yield* refusedLaunch([], LaunchMessages.text("refused"))
          }
          // What it reuses was done in the workspace it runs in (or in none), or it is gone for it.
          const workspace = plan.placement.workspace
          if (
            reused.some(
              ({ placement }) => placement.workspace !== null && placement.workspace !== workspace,
            )
          ) {
            return yield* refusedLaunch([], LaunchMessages.text("reuseGone"))
          }
          return { plan, launchable, targets, placement: plan.placement, role: plan.role }
        })

      /**
       * What the action `subject` works on when nobody names a target, near `workspace` (its
       * parent's, its rule's): that workspace. Nothing for one that works in no workspace, which
       * never takes the one it is launched from.
       */
      const inWorkspace = (subject: Subject, workspace: string | null) =>
        Effect.map(Stream.runHead(catalog.snapshot), (snapshot) => {
          const action = Option.isNone(snapshot) ? null : launchableIn(snapshot.value, subject)
          return workspace === null || (action !== null && isOutsideWorkspaces(action))
            ? { workspace: null, targets: [] }
            : { workspace, targets: [{ kind: WORKSPACE_KIND, id: workspace }] }
        })

      /** The runs above the run `id`, `id` first: what a step of it is planned with. */
      const chainOf = (id: string) =>
        Effect.map(SubscriptionRef.get(store.runs), (runs) => {
          const self = runs.get(id)
          return self === undefined ? [] : [self, ...ancestorRunsOf(runs, id)]
        })

      const launch = Effect.fn("runs.Launcher.launch")(function* (
        request: LaunchRequest,
        by: LaunchedBy,
        options?: { readonly notBefore?: number },
      ) {
        // A plugin being swapped has no kinds now: the launch waits for them, 5 s at most.
        yield* gate.settled
        // A folder renamed since the last look is seen now, and the launch refused for it.
        yield* workspaces.recheck
        const parent =
          by._tag === "Run"
            ? Option.getOrUndefined(yield* Effect.option(store.get(by.run)))
            : undefined
        const { plan, launchable, targets, placement, role } = yield* planned(
          request,
          by._tag,
          parent === undefined ? [] : yield* chainOf(parent.id),
        )
        if (plan.seen !== request.seen) {
          return yield* refusedLaunch([{ _tag: "Changed" }], LaunchMessages.text("changed"))
        }
        const run = yield* oneAtATime(
          create({
            // What I confirmed in the dialog is mine.
            grant:
              parent === undefined
                ? grantOf({ _tag: "Me" })
                : grantOf({ _tag: "Step", parent: parent.grant }),
            request,
            by,
            launchable,
            role,
            targets,
            placement,
            inputs: plan.inputs.map(({ name, value, source, trust }) => ({
              name,
              value,
              source,
              trust,
            })),
            parent,
            fromParent: null,
            ...(options?.notBefore === undefined ? {} : { notBefore: options.notBefore }),
          }),
        )
        // A session I open starts at once: its task is a conversation, which no place holds.
        if (by._tag === "Me" && endsAtFirstMessage(run)) yield* startAdmitted(run.id)
        return run
      })

      const launchMany = Effect.fn("runs.Launcher.launchMany")(function* (
        requests: ReadonlyArray<LaunchRequest>,
      ) {
        if (requests.length > LAUNCH_MANY_AT_MOST) {
          return yield* Effect.fail(
            new Refused({ message: QueueMessages.text("tooMany", { max: LAUNCH_MANY_AT_MOST }) }),
          )
        }
        yield* gate.settled
        yield* workspaces.recheck
        const by: LaunchedBy = { _tag: "Me" }
        // Planned outside the lock, four at a time: a slow forge holds no other launch.
        const plans = yield* Effect.forEach(
          requests,
          (request) =>
            Effect.result(
              Effect.gen(function* () {
                const one = yield* planned(request, by._tag, [])
                if (one.plan.seen !== request.seen) {
                  return yield* refusedLaunch([{ _tag: "Changed" }], LaunchMessages.text("changed"))
                }
                return one
              }),
            ),
          { concurrency: 4 },
        )
        const ready = plans.flatMap((planned, index) => {
          if (Result.isFailure(planned)) return []
          const { plan, launchable, targets, placement, role } = planned.success
          const request = requests[index]
          if (request === undefined) return []
          const made: Made = {
            grant: grantOf({ _tag: "Me" }),
            request,
            by,
            launchable,
            role,
            targets,
            placement,
            inputs: plan.inputs.map(({ name, value, source, trust }) => ({
              name,
              value,
              source,
              trust,
            })),
            parent: undefined,
            fromParent: null,
          }
          return [{ index, made }]
        })
        const group = `group-${randomUUID()}`
        const { outcomes, kept } = yield* oneAtATime(
          createMany(
            ready.map((one) => one.made),
            group,
          ),
          // Not strict: a refused one is an outcome, never a failure.
        ).pipe(Effect.orDie)
        const launched: Array<string> = []
        const refused: Array<{ readonly index: number; readonly needs: LaunchRefused["needs"] }> =
          []
        plans.forEach((planned, index) => {
          if (Result.isFailure(planned)) refused.push({ index, needs: planned.failure.needs })
        })
        ready.forEach((one, place) => {
          const outcome = outcomes[place]
          if (outcome === undefined) return
          if (Result.isSuccess(outcome)) launched.push(outcome.success)
          else refused.push({ index: one.index, needs: outcome.failure.needs })
        })
        // Sessions I open start at once, as one launched alone does.
        for (const run of kept) if (endsAtFirstMessage(run)) yield* startAdmitted(run.id)
        return {
          group,
          launched,
          refused: refused.toSorted((a, b) => a.index - b.index),
        }
      })

      /** The session `id`, or why nothing is launched from it. */
      const sessionOf = (id: string) =>
        sessions
          .get(id)
          .pipe(Effect.mapError(() => refusedLaunch([], LaunchMessages.text("sessionGone"))))

      /** `session` as the ancestor of what it launches: the runs it launched, and their steps. */
      const sessionAbove = (session: Session) =>
        Effect.map(SubscriptionRef.get(store.runs), (runs): Ancestor => {
          const ofSession = (run: Run | undefined) =>
            run?.launchedBy._tag === "Session" && run.launchedBy.session === session.id
          return {
            grant: session.grant,
            started: [...runs.values()].filter(
              (run) => ofSession(run) || ancestorRunsOf(runs, run.id).some(ofSession),
            ).length,
          }
        })

      /** Refuses one more launch below `ancestors`, nearest first, past what one of them allows. */
      const withinBounds = (ancestors: ReadonlyArray<Ancestor>) => {
        switch (refusedBelow(ancestors)) {
          case "depth":
            return Effect.fail(
              refusedLaunch(
                [],
                RunMessages.text("limit.depth", { n: ancestors.at(-1)?.grant.depth ?? 0 }),
              ),
            )
          case "starts": {
            const full = ancestors.find((one) => one.started >= one.grant.starts)
            return Effect.fail(
              refusedLaunch([], RunMessages.text("limit.starts", { n: full?.grant.starts ?? 0 })),
            )
          }
          case null:
            return Effect.void
        }
      }

      const launchByTool = Effect.fn("runs.Launcher.launchByTool")(function* (
        asked: LaunchRequest,
        from: {
          readonly session: string
          readonly toolUse: string | null
          readonly tool: string
        },
      ) {
        yield* gate.settled
        yield* workspaces.recheck
        const request = { ...asked, session: from.session }
        /** The run it works for, while it lives. */
        const parentOf = (session: Session) =>
          Effect.map(SubscriptionRef.get(store.runs), (runs) => {
            const run = session.run === null ? undefined : runs.get(session.run)
            return run !== undefined && isLive(run.status) ? run : undefined
          })
        const above = yield* parentOf(yield* sessionOf(from.session))
        const { plan, launchable, targets, placement, role } = yield* planned(
          request,
          "Session",
          above === undefined ? [] : yield* chainOf(above.id),
        )
        return yield* oneAtATime(
          Effect.gen(function* () {
            // As they are now, under the lock: two calls at once never both take the last place.
            const session = yield* sessionOf(from.session)
            const parent = yield* parentOf(session)
            const runs = yield* SubscriptionRef.get(store.runs)
            yield* withinBounds([
              yield* sessionAbove(session),
              ...(parent === undefined ? [] : ancestorsOf(runs, parent.id)),
            ])
            return yield* create({
              grant: grantOf({
                _tag: "Claude",
                session: session.grant,
                mode: session.permissionMode,
              }),
              request: { ...request, seen: plan.seen ?? "" },
              by: {
                _tag: "Session",
                session: session.id,
                toolUse: from.toolUse,
                by: "claude",
                tool: from.tool,
              },
              launchable,
              role,
              targets,
              placement,
              inputs: plan.inputs.map(({ name, value, source, trust }) => ({
                name,
                value,
                source,
                trust: session.readOutside ? "outside" : trust,
              })),
              parent,
              fromParent: null,
              readOutside: session.readOutside,
              // Its call gives Claude its end: nobody else owes it, nor tells me it ended.
              tell: "told",
            })
          }),
        )
      })

      const launchAll = Effect.fn("runs.Launcher.launchAll")(function* (
        requests: ReadonlyArray<LaunchRequest>,
        by: LaunchedBy,
        options: { readonly tell: Run["tell"]; readonly outside: boolean; readonly grant: Grant },
      ) {
        if (requests.length === 0 || requests.length > LAUNCH_TARGETS_AT_MOST) {
          return yield* refusedLaunch(
            [],
            LaunchMessages.text("tooManyTargets", { max: LAUNCH_TARGETS_AT_MOST }),
          )
        }
        yield* gate.settled
        yield* workspaces.recheck
        const from = by._tag === "Session" ? by.session : null
        if (from !== null) {
          const session = yield* sessionOf(from)
          if (session.grant.behind === "nobody" || session.grant.shadow) {
            return yield* refusedLaunch([], LaunchMessages.text("nobodyBehind"))
          }
        }
        // Planned one after the other, refused at the first need: nothing starts.
        const ready: Array<Made> = []
        for (const request of requests) {
          const { plan, launchable, targets, placement, role } = yield* planned(
            request,
            by._tag,
            [],
          )
          if (plan.seen !== request.seen) {
            return yield* refusedLaunch([{ _tag: "Changed" }], LaunchMessages.text("changed"))
          }
          ready.push({
            grant: options.grant,
            request,
            by,
            launchable,
            role,
            targets,
            placement,
            inputs: plan.inputs.map(({ name, value, source, trust }) => ({
              name,
              value,
              source,
              // What a session that read outside text asked for is outside, whoever typed it.
              trust: options.outside ? "outside" : trust,
            })),
            parent: undefined,
            fromParent: null,
            readOutside: options.outside,
            tell: options.tell,
          })
        }
        const group = ready.length > 1 ? `group-${randomUUID()}` : null
        const { kept } = yield* oneAtATime(
          Effect.gen(function* () {
            if (from !== null) {
              // The session counts as the ancestor of what it launched, counted under the lock.
              yield* withinBounds([yield* sessionAbove(yield* sessionOf(from))])
            }
            return yield* createMany(ready, group, true)
          }),
        )
        // A session I open from a session's composer starts at once, as one launched alone does.
        for (const run of kept) if (endsAtFirstMessage(run)) yield* startAdmitted(run.id)
        return kept
      })

      /** Whether `path` is inside `dir`, as written or as the disk resolves both. */
      const isUnder = (dir: string, path: string) =>
        Effect.gen(function* () {
          if (isWithin(resolve(path), resolve(dir))) return true
          return isWithin(yield* realPathOf(path), yield* realPathOf(dir))
        }).pipe(Effect.provideService(FileSystem.FileSystem, fs))

      /** The child of `parent` that was launched as its step `step`, when it has one. */
      const stepOf = (parent: string, step: string) =>
        Effect.map(SubscriptionRef.get(store.runs), (runs) =>
          [...runs.values()].find(
            (run) =>
              run.parent === parent &&
              run.launchedBy._tag === "Run" &&
              run.launchedBy.step === step,
          ),
        )

      /** Refused while a run under way holds the session `id`, or is about to take it up. */
      const sessionFree = (id: string) =>
        Effect.flatMap(SubscriptionRef.get(store.runs), (runs) =>
          [...runs.values()].some(
            (run) =>
              isRunUnderWay(run.status) &&
              (run.sessions.includes(id) || run.continues?.session === id),
          )
            ? Effect.fail(refusedLaunch([], LaunchMessages.text("continueBusy")))
            : Effect.void,
        )

      /**
       * What a child of `parent` takes up (`ChildLaunch.continues`): the run `from` and its first
       * session. Refused when `from` is not kept, is of another action, did not succeed or opened
       * no session, or is neither a child of `parent`, nor behind me as `parent` is, nor what I
       * reuse by launching `parent` again (`Reuse`). Marked `readOutside` when that run is or when the message holds text of the outside.
       */
      const continuedBy = (
        parent: Run,
        subject: ChildLaunch["subject"],
        asked: NonNullable<ChildLaunch["continues"]>,
      ) =>
        Effect.gen(function* () {
          const from = yield* store
            .get(asked.run)
            .pipe(Effect.mapError(() => refusedLaunch([], LaunchMessages.text("continueGone"))))
          const mine = parent.grant.behind === "me" && from.grant.behind === "me"
          // Started again by me from another run (`reusedFor`): what a rule's run opened is reused.
          const again = parent.launchedBy._tag === "Me" && (parent.request.reuse ?? null) !== null
          const allowed = from.parent === parent.id || mine || again
          const action = subjectKey(subject)
          if (action !== subjectKey(from.subject) || !allowed) {
            return yield* refusedLaunch([], LaunchMessages.text("continueNotMine"))
          }
          if (from.status !== "succeeded") {
            return yield* refusedLaunch([], LaunchMessages.text("continueNotOver", { action }))
          }
          const [session] = from.sessions
          const kind = yield* Effect.option(catalog.kindOf(subject))
          if (session === undefined || Option.isNone(kind) || kind.value.continue === undefined) {
            return yield* refusedLaunch([], LaunchMessages.text("continueNoSession", { action }))
          }
          return {
            from,
            continues: { run: from.id, session, message: asked.message },
            readOutside: from.readOutside || asked.outside === true,
          }
        })

      /** The targets and the inputs of `run`, for the run that takes up its session. */
      const givenAgain = (run: Run): Pick<ChildLaunch, "targets" | "inputs"> => ({
        targets: Object.values(run.targets)
          .flat()
          .map(({ kind, id }) => ({ kind, id })),
        inputs: Object.fromEntries(
          run.inputs.flatMap(({ name, value, trust }) =>
            value === null ? [] : [[name, { value, trust }]],
          ),
        ),
      })

      /**
       * A child of `parentId`, planned without a dialog and launched with `LaunchedBy.Run`. The
       * workspace is the parent's; its inputs keep the trust their parent gave them; its grant is
       * its parent's narrowed, refused past what its tree may start (`refusedBelow`, counted with
       * the launch, under the same lock); it is marked as its parent; it never runs in a plugin's
       * data. Planned with its ancestors alone: refused on a target one of them holds, it waits in
       * the queue for one another family holds. With `once`, the child of the same `step` it already has
       * is given back instead, planned or not.
       */
      const launchChild = Effect.fn("runs.Launcher.launchChild")(function* (
        parentId: string,
        asked: ChildLaunch,
      ) {
        const parent = yield* store
          .get(parentId)
          .pipe(Effect.mapError((refused) => refusedLaunch([], refused.message)))
        // Given back before any plan: a body replayed after a restart finds its child as it is
        // (ended, cut or waiting), whatever it would be planned as now.
        if (asked.once === true) {
          const there = yield* stepOf(parentId, asked.step)
          if (there !== undefined) return there
        }
        const continued =
          asked.continues === undefined
            ? undefined
            : yield* continuedBy(parent, asked.subject, asked.continues)
        const child = continued === undefined ? asked : { ...asked, ...givenAgain(continued.from) }
        yield* gate.settled
        const { workspace, targets: onWorkspace } = yield* inWorkspace(
          child.subject,
          (continued?.from ?? parent).placement.workspace,
        )
        const request: LaunchRequest = {
          subject: child.subject,
          targets: { target: child.targets.length > 0 ? child.targets : onWorkspace },
          inputs: Object.fromEntries(
            Object.entries(child.inputs).map(([name, input]) => [name, input.value]),
          ),
          workspace,
          seen: "",
        }
        yield* workspaces.recheck
        const { plan, launchable, targets, ...own } = yield* planned(
          request,
          "Run",
          yield* chainOf(parent.id),
        )
        const placement =
          continued !== undefined
            ? inParentOf(continued.from, own.placement)
            : child.place === "parent"
              ? inParentOf(parent, own.placement)
              : own.placement
        // Never in a plugin's data, so that a child's session can never work on what a plugin
        // keeps. Daive's home may hold repositories (a sandbox's), so only its data folder is
        // refused.
        if (
          placement.workspace !== null &&
          (yield* isUnder(join(home.directory, PLUGINS_DATA_FOLDER), placement.path))
        ) {
          return yield* refusedLaunch([], LaunchMessages.text("childInData"))
        }
        return yield* oneAtATime(
          Effect.gen(function* () {
            // Counted on the runs kept, under the lock: two steps at once never both take the
            // last place.
            // Under the lock too: two launches of the same step at once make one child.
            if (child.once === true) {
              const there = yield* stepOf(parentId, child.step)
              if (there !== undefined) return there
            }
            yield* withinBounds(ancestorsOf(yield* SubscriptionRef.get(store.runs), parent.id))
            // Under the lock too: two runs never take up the same session at once.
            if (continued !== undefined) yield* sessionFree(continued.continues.session)
            return yield* create({
              grant: grantOf({ _tag: "Step", parent: parent.grant }),
              ...(continued === undefined
                ? {}
                : { continues: continued.continues, readOutside: continued.readOutside }),
              request: { ...request, seen: plan.seen ?? "" },
              by: { _tag: "Run", run: parent.id, step: child.step },
              launchable,
              role: own.role,
              targets,
              placement,
              inputs: plan.inputs.map(({ name, value, source, trust }): ResolvedInput => {
                const from = source === "typed" ? child.inputs[name] : undefined
                return { name, value, source, trust: from?.trust ?? trust }
              }),
              parent,
              fromParent:
                child.sessions === undefined
                  ? null
                  : {
                      tools: [...child.sessions.tools],
                      instructions: child.sessions.instructions,
                    },
            })
          }),
        )
      })

      /** The steps being launched now, by `<parent>\u0000<step>`: taken until their run is kept. */
      const numbering = new Set<string>()
      const launchNumbered = Effect.fn("runs.Launcher.launchNumbered")(function* (
        parentId: string,
        prefix: string,
        child: Omit<ChildLaunch, "step">,
      ) {
        yield* Effect.annotateCurrentSpan(RUN_ATTRIBUTE, parentId)
        const runs = (yield* SubscriptionRef.get(store.runs)).values()
        // Counted and taken at once: two calls at the same time get two steps.
        const head = `${parentId}\u0000`
        const underWay = [...numbering]
          .filter((key) => key.startsWith(head))
          .map((key) => key.slice(head.length))
        const step = nextStepOf(runs, parentId, prefix, underWay)
        const key = `${head}${step}`
        numbering.add(key)
        return yield* launchChild(parentId, { ...child, step }).pipe(
          Effect.ensuring(Effect.sync(() => void numbering.delete(key))),
        )
      })

      /**
       * A launch with no dialog, a trigger's or a rule's, `by` saying which: planned on the server
       * on the targets given, as the `target` role. A plan with needs is refused with them: the
       * person is asked through the dialog, or the firing waits for them.
       */
      const launchAlone = (
        launch: Pick<TriggerLaunch, "subject" | "targets" | "inputs"> & {
          readonly workspace?: string | null
          readonly readOutside?: boolean
          /** The inputs people outside wrote: their names. */
          readonly outsideInputs?: ReadonlySet<string>
          /** Refused (`Need.Busy`) when a run of its subject is under way on one of its targets. */
          readonly notTwice?: boolean
          /** It waits in the queue for my go-ahead, saying why. */
          readonly approval?: Text | null
          /** A dry run (`LaunchRequest.shadow`). */
          readonly shadow?: boolean
        },
        by: LaunchedBy,
        grant: Grant,
      ): Effect.Effect<Run, LaunchRefused> =>
        Effect.gen(function* () {
          const request: LaunchRequest = {
            subject: launch.subject,
            targets: { target: [...launch.targets] },
            inputs: { ...launch.inputs },
            workspace: launch.workspace ?? null,
            seen: "",
            ...(launch.shadow === true ? { shadow: true as const } : {}),
          }
          // A rule that fires while its kind's plugin is swapped finds the kind once it is back.
          yield* gate.settled
          yield* workspaces.recheck
          const { plan, launchable, targets, placement, role } = yield* planned(
            request,
            by._tag,
            [],
          )
          return yield* oneAtATime(
            Effect.gen(function* () {
              if (launch.notTwice === true) {
                // Read with the launch, under the same lock: nothing can start there in between.
                const held = [...(yield* SubscriptionRef.get(store.runs)).values()]
                const busy = busyNeeds(
                  launchable,
                  targets,
                  held.filter((run) => isRunUnderWay(run.status)),
                )
                if (busy.length > 0) return yield* refusedLaunch(busy, refusalOf(busy, true))
              }
              return yield* create({
                grant,
                request: { ...request, seen: plan.seen ?? "" },
                by,
                launchable,
                role,
                targets,
                placement,
                inputs: plan.inputs.map(({ name, value, source, trust }) => ({
                  name,
                  value,
                  source,
                  trust:
                    source === "typed" && launch.outsideInputs?.has(name) === true
                      ? ("outside" as const)
                      : trust,
                })),
                parent: undefined,
                fromParent: null,
                readOutside: launch.readOutside === true,
                approval: launch.approval ?? null,
              })
            }),
          )
        })

      const launchByTrigger = Effect.fn("runs.Launcher.launchByTrigger")(function* (
        plugin: string,
        launch: TriggerLaunch,
        approval?: Text | null,
      ) {
        const mine = (yield* preferences.get).sessions.permissionMode
        return yield* launchAlone(
          { ...launch, approval: approval ?? null },
          { _tag: "Trigger", trigger: triggerKeyOf(plugin, launch.trigger) },
          grantOf({ _tag: "Alone", behind: "nobody", mine }),
        )
      })

      const launchByRule = Effect.fn("runs.Launcher.launchByRule")(function* (
        rule: Rule,
        firing: RuleFiring,
      ) {
        yield* gate.settled
        // With no target, the workspace given is its target, as a child's is its parent's.
        const { workspace, targets } =
          firing.target === null
            ? yield* inWorkspace(rule.subject, firing.workspace ?? null)
            : { workspace: null, targets: [firing.target] }
        const mine = (yield* preferences.get).sessions.permissionMode
        const run = yield* launchAlone(
          {
            subject: rule.subject,
            targets,
            inputs: { ...rule.inputs, ...firing.inputs },
            workspace,
            readOutside: firing.outside === true,
            outsideInputs: new Set(firing.outside === true ? Object.keys(firing.inputs ?? {}) : []),
            notTwice: firing.notTwice === true,
            approval: firing.approval ?? null,
            shadow: firing.shadow === true,
          },
          {
            _tag: "Rule",
            rule: ruleKeyOf(rule),
            event: firing.event,
            depth: firing.depth,
            ...(firing.released === true ? { released: true } : {}),
            name: rule.name,
            ...(rule.schedule === undefined ? {} : { scheduled: true }),
            ...(rule.quiet === true ? { quiet: true } : {}),
          },
          // My go-ahead is mine; a rule that fired alone, whoever owns it, has the rule behind it.
          firing.released === true
            ? grantOf({ _tag: "Me" })
            : grantOf({ _tag: "Alone", behind: "rule", mine }),
        )
        // My yes to the rule saw this very action, its checks included: it approves them.
        if (
          firing.released !== true &&
          !run.grant.shadow &&
          run.checks !== null &&
          run.placement.workspace !== null &&
          rule.allowed?.saw?.digest === run.digest
        ) {
          yield* checkApprovals.approve(
            run.placement.workspace,
            run.checks.commands.map((command) => command.run),
          )
        }
        return run
      })

      const resume = Effect.fn("runs.Launcher.resume")(function* (
        id: string,
        options?: { readonly byPlugin?: boolean },
      ): Effect.fn.Return<RunSummary, Refused> {
        const byPlugin = options?.byPlugin === true
        const run = yield* store.get(id)
        const notResumable = new Refused({ message: RunMessages.text("notResumable") })
        if (run.status !== "interrupted" && run.status !== "failed") return yield* notResumable
        if (run.startedAt === null) {
          // Cut before its body started: it starts again, from its placement.
          if (run.status !== "interrupted") return yield* notResumable
          yield* update(id, (current, now) => moved(current, "preparing", now, { error: null }))
          yield* fork(id, "start", byPlugin)
          return summaryOf(yield* store.get(id))
        }
        if (run.checked?.state === "checking" || run.checked?.state === "failed") {
          // Its body ended: its checks run again, on the folder as it is now, never its body. A
          // plugin's Resume enters with nobody behind it: their admission may ask me.
          yield* update(id, (current, now) => moved(current, "running", now, { error: null }))
          yield* fork(id, "checks", byPlugin)
          return summaryOf(yield* store.get(id))
        }
        const kind = yield* catalog
          .kindOf(run.subject)
          .pipe(Effect.mapError(() => new Refused({ message: RunMessages.text("kindGone") })))
        if (run.checked?.state === "repairing" && kind.resume === undefined) {
          // Its repair was cut and cannot go on: the round that follows it, never a second one.
          yield* update(id, (current, now) => moved(current, "running", now, { error: null }))
          yield* fork(id, "checks", byPlugin)
          return summaryOf(yield* store.get(id))
        }
        // A repair cut: its kind's Resume goes on with it, then its checks decide.
        if (kind.resume === undefined) return yield* notResumable
        // Its session went on in a later run (`Run.continues`): it is that run's now.
        const runs = [...(yield* SubscriptionRef.get(store.runs)).values()]
        const session = run.sessions[0]
        if (
          session !== undefined &&
          runs.some((it) => it.createdAt > run.createdAt && it.sessions.includes(session))
        ) {
          return yield* new Refused({ message: RunMessages.text("sessionWentOn") })
        }
        yield* update(id, (current, now) => moved(current, "running", now, { error: null }))
        yield* fork(id, "resume", byPlugin)
        return summaryOf(yield* store.get(id))
      })

      const answerWait = Effect.fn("runs.Launcher.answerWait")(function* (
        id: string,
        wait: string,
        answer: WaitAnswer,
      ) {
        const run = yield* store.get(id)
        const held = run.waits.find((it) => it.id === wait)
        if (answer._tag === "Confirm") {
          if (held !== undefined && held._tag !== "Confirm") {
            return yield* new Refused({ message: RunMessages.text("wrongAnswer") })
          }
          const deferred = answers.get(answerKey(id, wait))
          if (deferred === undefined) {
            return yield* new Refused({ message: RunMessages.text("noSuchWait") })
          }
          yield* Deferred.succeed(deferred, answer.allow)
          return
        }
        if (held === undefined) {
          return yield* new Refused({
            message: RunMessages.text(
              taken.has(answerKey(id, wait)) ? "answeredAlready" : "noSuchWait",
            ),
          })
        }
        if (held._tag !== "Ask") {
          return yield* new Refused({ message: RunMessages.text("wrongAnswer") })
        }
        if (held.answer !== null) {
          return yield* new Refused({ message: RunMessages.text("answeredAlready") })
        }
        const checked = checkAnswer(held.form, { choice: answer.choice, values: answer.values })
        if (checked._tag === "Issues") {
          return yield* new Refused({
            message: RunMessages.text("ask.invalid"),
            issues: checked.issues,
          })
        }
        // Written in the wait, once: of two tabs, the second finds it answered.
        const outcome = { written: false }
        yield* update(id, (current, now) => {
          const found = current.waits.find((it) => it.id === wait)
          if (found?._tag !== "Ask" || found.answer !== null) return current
          outcome.written = true
          return withWaits(
            current,
            current.waits.map((it) => (it.id === wait ? { ...found, answer: checked.answer } : it)),
            now,
          )
        })
        if (!outcome.written) {
          return yield* new Refused({ message: RunMessages.text("answeredAlready") })
        }
      })

      /** The kind of `run`, when its plugin is loaded. */
      const kindOfRun = (run: Run) =>
        Effect.map(Effect.option(catalog.kindOf(run.subject)), Option.getOrUndefined)

      /** The run, ended `cancelled` now: its body or abandon path stopped with its children. */
      const endNow = (run: Run, error: Text) =>
        Effect.gen(function* () {
          yield* halt(run)
          const seen = yield* receipts.close(yield* store.get(run.id))
          yield* update(run.id, (current, now) =>
            sealed(
              current,
              moved(current, "cancelled", now, { waits: [], error, abandoning: false }),
              seen,
            ),
          )
        })

      const abandon = Effect.fn("runs.Launcher.abandon")(function* (
        id: string,
      ): Effect.fn.Return<void, Refused> {
        const run = yield* store.get(id)
        // A second Abandon during the path ends it at once.
        if (run.abandoning) return yield* endNow(run, RunMessages.text("stopped"))
        if (!canAbandon(run)) {
          return yield* new Refused({ message: RunMessages.text("notAbandonable") })
        }
        const kind = yield* kindOfRun(run)
        if (kind?.cancel === undefined) return yield* endNow(run, RunMessages.text("abandoned"))
        yield* halt(run)
        yield* update(id, (current, now) => ({
          ...moved(current, "running", now, { waits: [], error: null, abandoning: true }),
          updatedAt: now,
        }))
        yield* fork(id, "cancel")
      })

      const stop = Effect.fn("runs.Launcher.stop")(function* (
        id: string,
      ): Effect.fn.Return<void, Refused> {
        const run = yield* store.get(id)
        if (run.abandoning) return yield* abandon(id)
        if (isLive(run.status) || run.status === "interrupted") {
          const kind = yield* kindOfRun(run)
          if (kind?.cancel !== undefined) return yield* abandon(id)
        }
        return yield* stopNow(id)
      })

      const pause = Effect.fn("runs.Launcher.pause")(function* (
        id: string,
      ): Effect.fn.Return<void, Refused> {
        const run = yield* store.get(id)
        if (!canPause(run)) {
          return yield* new Refused({ message: RunMessages.text("notPausable") })
        }
        yield* halt(run)
        yield* update(id, (current, now) =>
          moved(current, "interrupted", now, {
            waits: [],
            error: RunMessages.text("paused"),
            paused: true,
          }),
        )
      })

      /** The runs `startAdmitted` is starting now: a second call for one finds nothing to do. */
      const admitting = new Set<string>()

      /** `f` on the run `id` while it is still `queued`: a Stop meanwhile wins. */
      const whileQueued = (id: string, f: (run: Run, now: number) => Run) =>
        Effect.ignore(
          store.update(id, (current, now) =>
            current.status === "queued" ? f(current, now) : current,
          ),
        )

      const cancelQueued = Effect.fn("runs.Launcher.cancelQueued")(function* (
        id: string,
        why: Text,
      ) {
        let left = false
        yield* whileQueued(id, (current, now) => {
          left = true
          return moved(current, "cancelled", now, { error: why })
        })
        return left
      })

      const dryRunQueued = Effect.fn("runs.Launcher.dryRunQueued")(function* (id: string) {
        const run = (yield* SubscriptionRef.get(store.runs)).get(id)
        if (run === undefined || run.grant.shadow) return false
        if (!(yield* dryRunsOf(run.subject))) return false
        let changed = false
        yield* whileQueued(id, (current, now) => {
          if (current.hold?.approval !== true || current.grant.shadow) return current
          changed = true
          return {
            ...current,
            grant: { ...current.grant, shadow: true },
            request: { ...current.request, shadow: true },
            updatedAt: now,
          }
        })
        return changed
      })

      /**
       * The root `run`, waiting since long, planned again on what it would run now, with its
       * ancestors alone (an orphan step has some). `true` when it may start (its plan as it was,
       * or a new one taken by a run started alone that takes the same folder and target); `false`
       * when it stays queued (for the gate to admit again on new claims) or ended.
       */
      const plannedAgain = (run: Run) =>
        Effect.gen(function* () {
          const all = yield* SubscriptionRef.get(store.runs)
          const prepared = yield* planner.prepare(
            run.request,
            undefined,
            ancestorRunsOf(all, run.id),
            undefined,
            yield* adoptedFor(run.request),
          )
          const { plan, launchable } = prepared
          const gone = plan.needs.find((need) => need._tag === "TargetGone")
          if (gone?._tag === "TargetGone") {
            // Its target did not answer: tried again later, then left to my Retry.
            yield* whileQueued(run.id, (current, now) => {
              const hold = current.hold ?? holdOf(current)
              const tries = hold.tries + 1
              return withHold(
                current,
                { ...hold, tries, notBefore: retryAt(tries, now), note: gone.reason },
                now,
              )
            })
            return false
          }
          if (
            launchable === null ||
            plan.needs.length > 0 ||
            plan.placement === null ||
            plan.role === null
          ) {
            yield* whileQueued(run.id, (current, now) =>
              moved(current, "cancelled", now, {
                error: QueueMessages.text("notPlannedAgain", {
                  why: refusalOf(plan.needs, launchable !== null),
                }),
              }),
            )
            return false
          }
          if (plan.seen === run.request.seen) return true
          const role = plan.role
          const placement = plan.placement
          const targets = targetsBy(role, prepared.targets)
          const inputs = plan.inputs.map(({ name, value, source, trust }) => ({
            name,
            value,
            source,
            trust,
          }))
          const startsAlone = startedAlone(run)
          const claims = claimsOf(
            launchable,
            placement,
            targets,
            yield* opensSession(launchable.subject),
          )
          let starts = false
          yield* whileQueued(run.id, (current, now) => {
            const next: Run = {
              ...current,
              digest: launchable.digest,
              label: launchable.label,
              declared: launchable.outputs,
              request: { ...current.request, seen: plan.seen ?? "" },
              targets,
              inputs,
              placement,
              claims,
              updatedAt: now,
            }
            launchedWith.set(run.id, launchable)
            const hold = current.hold ?? holdOf(current)
            // What I launched or approved waits for my yes to what changed; a run started alone
            // has no yes of mine to keep, and takes the new plan.
            if (!startsAlone) {
              return withHold(
                next,
                {
                  ...hold,
                  approval: true,
                  note: QueueMessages.text("planChanged"),
                  changes: planChangesOf(current, next),
                },
                now,
              )
            }
            // Another folder or target than the gate admitted it on: admitted again on them, its
            // wait counted from now (no second replan). Start now does the same: I press again,
            // told the risk of what it takes now.
            if (!sameClaims(current.claims, claims))
              return withHold(next, { ...hold, since: now }, now)
            starts = true
            return next
          })
          return starts
        })

      /** Whether the root run `run` was launched alone by a rule, my go-ahead not given to it. */
      const aloneByRule = (run: Run) =>
        run.parent === null &&
        run.launchedBy._tag === "Rule" &&
        run.grant.behind === "rule" &&
        run.hold?.approval !== true

      /**
       * `false` when the run `id`, launched alone by a rule, may no longer leave alone (`AloneStill`):
       * it then waits for my go-ahead, saying why. Any other run, `true`.
       */
      const stillAlone = (id: string) =>
        Effect.gen(function* () {
          const run = (yield* SubscriptionRef.get(store.runs)).get(id)
          if (run === undefined || run.launchedBy._tag !== "Rule" || !aloneByRule(run)) return true
          // A dry run writes nothing: it never becomes a request for my go-ahead (S3).
          if (run.grant.shadow) return true
          const why = yield* aloneStill.whyNot(run.launchedBy.rule)
          if (why === null) return true
          yield* whileQueued(id, (current, now) =>
            aloneByRule(current)
              ? withHold(
                  current,
                  { ...(current.hold ?? holdOf(current)), approval: true, note: why },
                  now,
                )
              : current,
          )
          return false
        })

      const startAdmitted = Effect.fn("runs.Launcher.startAdmitted")(function* (id: string) {
        if (admitting.has(id)) return
        admitting.add(id)
        yield* Effect.gen(function* () {
          const all = yield* SubscriptionRef.get(store.runs)
          const run = all.get(id)
          if (run === undefined || run.status !== "queued") return
          const parent = run.parent === null ? undefined : all.get(run.parent)
          const isStep =
            parent !== undefined &&
            (parent.status === "preparing" ||
              parent.status === "running" ||
              parent.status === "waiting")
          const now = yield* Clock.currentTimeMillis
          // A step goes as its parent just planned it; a root that waited long is planned again.
          const since = run.hold?.since ?? run.createdAt
          if (!isStep && now - since > REPLAN_AFTER_MS) {
            if (!(yield* plannedAgain(run))) return
          }
          // A rule's run that leaves alone leaves on my yes as it holds now, not as it held when
          // the rule fired: asked to ask first, turned off or changed meanwhile, it waits for me.
          if (!(yield* stillAlone(id))) return
          // Its move and its body's fork at once: a Stop finds one or the other.
          yield* Effect.uninterruptible(
            Effect.gen(function* () {
              const started = yield* store
                .update(id, (current, at) =>
                  current.status === "queued" ? moved(current, "preparing", at) : current,
                )
                .pipe(Effect.option)
              if (Option.isSome(started) && started.value.status === "preparing") {
                yield* fork(id, "start")
              }
            }),
          )
        }).pipe(Effect.ensuring(Effect.sync(() => void admitting.delete(id))))
      })

      return Launcher.of({
        launch,
        launchMany,
        launchAll,
        launchByTool,
        launchChild,
        launchNumbered,
        launchByTrigger,
        launchByRule,
        resume,
        answerWait,
        stop,
        pause,
        abandon,
        startAdmitted,
        cancelQueued,
        dryRunQueued,
      })
    }),
  )
}
