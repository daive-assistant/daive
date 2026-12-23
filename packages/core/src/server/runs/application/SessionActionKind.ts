import {
  type ActionDef,
  DEFAULT_PREFERENCES,
  endsAtFirstMessage,
  fingerprint,
  type InputSpec,
  type LabelledRef,
  literal,
  MODEL_ALIASES,
  PermissionMode,
  type Preferences as PreferencesValue,
  SessionKindMessages,
  sessionPolicyOf,
  WORKSPACE_KIND,
  WORKTREE_KIND,
} from "@daive/sdk/contracts"
import {
  type ActionKind,
  type FollowState,
  type FollowWords,
  followAgain,
  followFrom,
  followTurns,
  type OwnSession,
  RunFailed,
  type RunScope,
} from "@daive/sdk/server"
import { Clock, Effect, Layer, Option, Schema, Stream } from "effect"
import { Catalog, CORE_OWNER } from "../../catalog/index.ts"
import { Preferences } from "../../settings/index.ts"
import { workOn } from "../domain/modelTexts.ts"
import { SESSION_KIND } from "../domain/notices.ts"
import { LinkedSessions } from "../ports/LinkedSessions.ts"

export { SESSION_KIND } from "../domain/notices.ts"

const t = SessionKindMessages.text

const name: InputSpec = {
  name: "name",
  type: "string",
  label: t("input.name"),
  help: t("input.name.help"),
  required: false,
}
const message: InputSpec = {
  name: "message",
  type: "text",
  label: t("input.message"),
  help: t("input.message.help"),
  required: false,
  multiline: true,
}
const base: InputSpec = {
  name: "base",
  type: "branch",
  label: t("input.base"),
  help: t("input.base.help"),
  required: false,
}

/** The modes a session offers, in the order the dialog lists them. */
const MODES: ReadonlyArray<PermissionMode> = ["default", "acceptEdits", "plan", "auto"]

/** The model choice that leaves it to Claude Code (`Preferences.sessions.model` is `null`). */
export const CLAUDE_CODE_MODEL = "default"

const isMode = Schema.is(PermissionMode)

/**
 * The mode and model of the session, prefilled from Settings › Sessions: the dialog
 * offers them, and a launch that does not say keeps the defaults.
 */
const optionsOf = (defaults: PreferencesValue["sessions"]): ReadonlyArray<InputSpec> => {
  const models = [
    CLAUDE_CODE_MODEL,
    ...MODEL_ALIASES,
    // A model set by hand earlier stays a choice.
    ...(defaults.model === null || (MODEL_ALIASES as ReadonlyArray<string>).includes(defaults.model)
      ? []
      : [defaults.model]),
  ]
  return [
    {
      name: "mode",
      type: { choice: [...MODES] },
      label: t("input.mode"),
      required: false,
      default: defaults.permissionMode,
      choiceLabels: Object.fromEntries(MODES.map((mode) => [mode, t(`input.mode.${mode}`)])),
    },
    {
      name: "model",
      type: { choice: models },
      label: t("input.model"),
      required: false,
      default: defaults.model ?? CLAUDE_CODE_MODEL,
      choiceLabels: Object.fromEntries(
        models.map((model) => [
          model,
          model === CLAUDE_CODE_MODEL
            ? t("input.model.default")
            : literal(model.charAt(0).toUpperCase() + model.slice(1)),
        ]),
      ),
    },
  ]
}

const isolatedSwitch: InputSpec = {
  name: "isolated",
  type: "boolean",
  label: t("input.isolated"),
  help: t("input.isolated.help"),
  required: false,
  default: false,
}

/** The core's three session actions, with the defaults of Settings › Sessions. */
export const sessionDefinitions = (
  defaults: PreferencesValue["sessions"],
): ReadonlyArray<ActionDef> => {
  const options = optionsOf(defaults)
  return [
    {
      name: "new",
      label: t("new"),
      description: t("new.description"),
      // Without a name, the session takes its folder's: the dialog shows it as the placeholder.
      inputs: [{ ...name, help: t("input.name.new.help") }, isolatedSwitch, ...options, message],
      outputs: [],
      // A workspace: Claude titles it from the first message. Anything else: named by its key.
      bindings: [
        { kind: "workspace" },
        { kind: "*", inputs: { name: { from: "target", field: "name" } } },
      ],
      // Where the target is, or a copy of its own named after it when the switch is on.
      placement: { _tag: "Isolated", name: "name", when: "isolated" },
      effects: "local",
      issues: [],
    },
    {
      name: "isolated",
      label: t("isolated"),
      description: t("isolated.description"),
      inputs: [{ ...name, required: true }, base, ...options, message],
      outputs: [],
      bindings: [
        { kind: "workspace" },
        { kind: "*", inputs: { name: { from: "target", field: "name" } } },
      ],
      placement: { _tag: "Isolated", name: "name", base: "base" },
      effects: "local",
      issues: [],
    },
    {
      name: "branch",
      label: t("branch"),
      description: t("branch.description"),
      inputs: [name, ...options, message],
      outputs: [],
      bindings: [{ kind: "*", inputs: { name: { from: "target", field: "branch" } } }],
      placement: { _tag: "TargetBranch" },
      effects: "local",
      issues: [],
    },
  ]
}

/** The definitions with the defaults of a Daive never set up. */
export const SESSION_DEFINITIONS: ReadonlyArray<ActionDef> = sessionDefinitions(
  DEFAULT_PREFERENCES.sessions,
)

/** Where I edit the core's session actions: their defaults. */
export const SESSION_EDITOR = "/settings/sessions"

/** What the run of a session Claude launched says while it follows it. */
const WORDS: FollowWords = { asleep: t("run.asleep"), lost: t("run.sessionLost") }

/** What the model reads when I resume such a run (English, model-facing). */
const CONTINUE = "Continue where you stopped."

const asFailed = (error: { readonly message: RunFailed["message"] }) =>
  new RunFailed({ message: error.message })

/** Follows `session` from `start` until Claude declares how it ended, unless it is blocked. */
const follow = (scope: RunScope, session: OwnSession, start: FollowState) =>
  followTurns(scope, session, start, WORDS, (end) =>
    Effect.gen(function* () {
      switch (end._tag) {
        case "Failed":
          return yield* new RunFailed({ message: t("run.failed", { reason: literal(end.error) }) })
        case "Limit":
          yield* scope.limitReached("turns")
          return yield* new RunFailed({ message: t("run.limit") })
        case "Silent":
          return false
        case "Declared": {
          if (end.verdict !== null) yield* scope.result(end.verdict)
          if (end.verdict?.verdict !== "blocked") return false
          yield* scope.waitForReply(session.id, t("run.blocked"))
          return true
        }
      }
    }),
  )

/**
 * The core's `session` action kind: it opens a session where the run is placed,
 * with the mode and model chosen in the dialog (Settings › Sessions prefills them) and the effort
 * of Settings › Sessions, and sends it the first message. The run records where and on what; the
 * session lives on after the run succeeded. The run of one Claude launched (Buddy's) follows it
 * until Claude declared how it ended, as an agent's does, so that Buddy is told.
 */
export const sessionActionKind = (
  preferences: Preferences["Service"],
  catalog: Catalog["Service"],
  sessions: Pick<LinkedSessions["Service"], "own">,
  /** What a model calls a target of each kind, now (`TargetKindInfo.modelName`). */
  modelNames: Effect.Effect<ReadonlyMap<string, string>> = Effect.succeed(new Map()),
): ActionKind => ({
  kind: SESSION_KIND,
  label: t("kind"),
  alwaysOpensSession: true,
  editorOf: () => SESSION_EDITOR,
  // Again on every change of the defaults, so that the dialog prefills the new ones.
  definitions: preferences.changes.pipe(
    Stream.map((now) => now.sessions),
    Stream.changesWith((a, b) => fingerprint(a) === fingerprint(b)),
    Stream.map(sessionDefinitions),
  ),
  start: (scope) =>
    Effect.gen(function* () {
      const value = (n: string) => scope.inputs.find((input) => input.name === n)?.value ?? null
      const title = value("name")
      const followed = !endsAtFirstMessage(scope.run)
      const since = yield* Clock.currentTimeMillis
      const defaults = (yield* preferences.get).sessions
      const mode = value("mode")
      const chosen = value("model")
      const model =
        typeof chosen === "string" ? (chosen === CLAUDE_CODE_MODEL ? null : chosen) : defaults.model
      // What the kinds of its targets let such a session use.
      const snapshot = yield* Stream.runHead(catalog.snapshot)
      const policy = Option.isSome(snapshot)
        ? sessionPolicyOf(
            snapshot.value.targetKinds,
            Object.values(scope.run.targets).flatMap((targets) => targets.map((one) => one.kind)),
          )
        : null
      const session = yield* scope
        .openSession({
          ...(typeof title === "string" && title.trim() !== "" ? { title } : {}),
          ...(policy?.disallowedTools === undefined
            ? {}
            : { disallowedTools: policy.disallowedTools }),
          ...(policy?.daiveTools === undefined ? {} : { daiveTools: policy.daiveTools }),
          permissionMode: isMode(mode) ? mode : defaults.permissionMode,
          ...(model === null ? {} : { model }),
          ...(defaults.effort === null ? {} : { effort: defaults.effort }),
          // A session I asked for may sleep, as one I open outside a run does.
          canSleep: true,
          // And is offered my actions as subagents, as one I open outside a run is.
          subagents: true,
          ...(followed ? { result: { verdict: true, outputs: [] } } : {}),
        })
        .pipe(Effect.mapError(asFailed))
      const typed = value("message")
      const first =
        typeof typed === "string" && typed.trim() !== ""
          ? typed
          : yield* defaultFirstMessage(scope.run.targets, modelNames)
      if (first !== null) {
        yield* session.send(first).pipe(Effect.mapError(asFailed))
        if (followed) yield* follow(scope, session, followFrom(since - 1, 0))
      }
    }),
  reattach: (scope) => takeBack(scope, sessions, null),
  resume: (scope) => takeBack(scope, sessions, CONTINUE),
})

/**
 * Follows again the session of a run a restart or my Pause cut, once told `message`. The run of a
 * session I opened has nothing more to do: it is there, or it never was.
 */
const takeBack = (
  scope: RunScope,
  sessions: Pick<LinkedSessions["Service"], "own">,
  message: string | null,
) =>
  Effect.gen(function* () {
    const [id] = scope.run.sessions
    if (id === undefined) return yield* new RunFailed({ message: t("run.noSession") })
    if (endsAtFirstMessage(scope.run)) return
    const session = sessions.own(id)
    const from = yield* followAgain(scope, session, WORDS)
    if (message !== null) yield* session.send(message).pipe(Effect.mapError(asFailed))
    yield* follow(scope, session, from)
  })

/**
 * The first message when the person wrote none: a session launched on targets (not a workspace or
 * a worktree, where the session waits) is told which, "Work on merge request team/api!42.", so that the model
 * reads them with their kind's tools.
 */
export const defaultFirstMessage = (
  targets: Readonly<Record<string, ReadonlyArray<LabelledRef>>>,
  modelNames: Effect.Effect<ReadonlyMap<string, string>>,
): Effect.Effect<string | null> =>
  Effect.gen(function* () {
    const named = Object.values(targets)
      .flat()
      .filter((ref) => ref.kind !== WORKSPACE_KIND && ref.kind !== WORKTREE_KIND)
    if (named.length === 0) return null
    const names = yield* modelNames
    return workOn(named.map((ref) => ({ kind: names.get(ref.kind) ?? ref.kind, label: ref.label })))
  })

/** Registers the session kind under the core, for as long as the app runs. */
export const SessionActionKindLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const preferences = yield* Preferences
    const sessions = yield* LinkedSessions
    const modelNames = Stream.runHead(catalog.snapshot).pipe(
      Effect.map(
        (snapshot) =>
          new Map(
            (snapshot._tag === "Some" ? snapshot.value.targetKinds : []).flatMap((info) =>
              info.modelName === undefined ? [] : [[info.kind, info.modelName] as const],
            ),
          ),
      ),
    )
    yield* catalog.registerActionKind(
      CORE_OWNER,
      sessionActionKind(preferences, catalog, sessions, modelNames),
    )
  }),
)
