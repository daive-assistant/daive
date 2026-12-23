import {
  checkValue,
  isSleeping,
  issuePlace,
  issueText,
  literal,
  type OutputSpec,
  readTargets,
  renderTemplate,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import {
  type ActionKind,
  Catalog,
  Events,
  type OwnSession,
  RunFailed,
  type RunScope,
  Sessions,
} from "@daive/sdk/server"
import { Clock, Effect, Option, Stream } from "effect"
import { AgentMessages } from "../../messages.ts"
import type { AgentDocument } from "../../shared/document.ts"
import {
  AGENT_KIND,
  actionDefOf,
  agentRoute,
  CONTINUE,
  correctionOf,
  listensOf,
  MAX_CORRECTIONS,
  outputProblemsOf,
  outputsOf,
  sessionSpecOf,
} from "../domain/agent.ts"
import { advance, type Ended, type FollowState, followFrom, linkOf } from "../domain/turns.ts"

/** The run's wait while its session sleeps: the session's deadline is its `until`. */
const SLEEP_WAIT = "sleep"

import { AgentStore } from "./AgentStore.ts"
import { subagentSideOf } from "./subagentSide.ts"
import { variablesFor } from "./variables.ts"

const failed = (message: Text) => new RunFailed({ message })

/**
 * The `agent` kind of action: its definitions are the agent files; a run opens one session with
 * the agent's instructions, its inputs rendered in (text written by others fenced, by
 * `renderTemplate`), then follows its answers until one ends with a verdict other than "blocked",
 * a failure or the turn limit. While Claude sleeps (`sleep_until`), the run waits, not for me,
 * until the session's deadline, and goes on following it: it wakes with the session.
 */
export const makeAgentKind = Effect.gen(function* () {
  const store = yield* AgentStore
  const sessions = yield* Sessions
  const catalog = yield* Catalog
  const events = yield* Events

  /** The agent a run is of, as it is now: refused when it is gone or has problems. */
  const agentOf = (scope: RunScope) =>
    Effect.gen(function* () {
      const name = scope.run.subject.name
      const entry = yield* store.get(name)
      if (entry === undefined || entry.document === null) {
        return yield* failed(AgentMessages.text("run.missing", { name }))
      }
      if (entry.issues.length > 0) {
        return yield* failed(AgentMessages.text("run.invalid", { name }))
      }
      return entry.document
    })

  /** Fails the run when `value`, declared by Claude, does not fit the output `spec`. */
  const checkOutput = (spec: OutputSpec, value: Value) =>
    Effect.gen(function* () {
      const { value: checked, unknown } = yield* readTargets(spec.type, value, catalog.parse)
      const [first] = unknown
      if (first !== undefined) {
        const name = first.at === "" ? spec.name : `${spec.name}.${first.at}`
        return yield* failed(AgentMessages.text("run.outputNoTarget", { name }))
      }
      const wrong = checkValue(spec.type, checked)
      if (wrong !== null) {
        const name = issuePlace(spec.name, wrong)
        return yield* failed(
          AgentMessages.text("run.outputInvalid", { name, reason: issueText(wrong) }),
        )
      }
      return checked
    })

  /** What the run does when an answer ended: true to follow the next one. */
  const onEnded = (
    scope: RunScope,
    session: OwnSession,
    document: AgentDocument | null,
    ended: Ended,
    tries: { corrections: number },
  ) =>
    Effect.gen(function* () {
      yield* scope.addUsage(ended.usage)
      const end = ended.end
      switch (end._tag) {
        case "Failed":
          return yield* failed(AgentMessages.text("run.failed", { reason: literal(end.error) }))
        case "Limit":
          yield* scope.limitReached("turns")
          return yield* failed(AgentMessages.text("run.limit"))
        case "Silent":
          return false
        case "Asleep": {
          const summary = yield* session.summary.pipe(
            Effect.mapError(() => failed(AgentMessages.text("run.sessionLost"))),
          )
          yield* scope.wait({
            id: SLEEP_WAIT,
            reason: AgentMessages.text("run.asleep"),
            forMe: false,
            until: summary.sleep?.deadline ?? null,
          })
          return true
        }
        case "Declared": {
          const outputs = document === null ? [] : outputsOf(document)
          // An output asked and an `ok` that does not give it: Claude is told, twice at most.
          if (document?.output !== undefined && (end.verdict?.verdict ?? "ok") === "ok") {
            const problems = outputProblemsOf(outputs, end.data)
            if (problems.length > 0 && tries.corrections < MAX_CORRECTIONS) {
              tries.corrections += 1
              yield* scope.log(`correction ${tries.corrections}`)
              yield* session
                .send(correctionOf(problems))
                .pipe(Effect.mapError((refused) => failed(refused.message)))
              return true
            }
          }
          if (end.verdict !== null) yield* scope.result(end.verdict)
          for (const [name, value] of Object.entries(end.data)) {
            const spec = outputs.find((one) => one.name === name)
            if (spec === undefined) continue
            // Written by the model: checked here, so that a wrong value fails the run with a
            // sentence of its own instead of reaching the core as a bug of the kind.
            const checked = yield* checkOutput(spec, value as Value)
            yield* scope.output(name, checked)
          }
          const link = linkOf(end.verdict)
          if (link !== null) {
            const found = yield* catalog.parse(link)
            for (const target of found) {
              yield* scope.produced({
                kind: target.ref.kind,
                id: target.ref.id,
                label: target.label,
              })
            }
          }
          if (end.verdict?.verdict === "blocked") {
            yield* scope.waitForReply(session.id, AgentMessages.text("run.blocked"))
            return true
          }
          return false
        }
      }
    })

  /**
   * Follows `session` from `start` until an answer ends the run. Entries at or before
   * `start.since` were followed already (or happened before this run): they only feed the state.
   */
  const follow = (
    scope: RunScope,
    session: OwnSession,
    document: AgentDocument | null,
    start: FollowState,
  ) =>
    Effect.gen(function* () {
      let state = start
      let done = false
      const tries = { corrections: 0 }
      yield* session.watch.pipe(
        Stream.mapError(() => failed(AgentMessages.text("run.sessionLost"))),
        Stream.runForEachWhile((entry) =>
          Effect.gen(function* () {
            const [next, step] = advance(state, entry)
            state = next
            if (step === null) return true
            if (step._tag === "Woke") {
              yield* scope.unwait(SLEEP_WAIT)
              return true
            }
            const goOn = yield* onEnded(scope, session, document, step.ended, tries)
            done = !goOn
            return goOn
          }),
        ),
      )
      // The conversation ended before an answer did: its session was removed.
      if (!done) return yield* failed(AgentMessages.text("run.sessionLost"))
    })

  /**
   * Where a follower starts on a session that already exists: after its history, which the core
   * replays (and dates anew) when it loads the session after a restart. Loads it first, so that
   * `since` is after the replay. A session that still sleeps wakes the run with it; one that woke
   * meanwhile takes the run's wait away.
   */
  const resumeFrom = (scope: RunScope, session: OwnSession) =>
    Effect.gen(function* () {
      const loaded = yield* session.summary.pipe(
        Effect.mapError(() => failed(AgentMessages.text("run.sessionLost"))),
      )
      yield* session.watch.pipe(Stream.runHead, Effect.ignore)
      const now = yield* Clock.currentTimeMillis
      const asleep = isSleeping(loaded.sleep)
      const waited = scope.run.waits.some((it) => it._tag === "Kind" && it.id === SLEEP_WAIT)
      if (!asleep && waited) yield* scope.unwait(SLEEP_WAIT)
      return { ...followFrom(now, loaded.costUsd), asleep }
    })

  /** The session the run opened, as the agents hold it: lost once it is no longer held. */
  const sessionOf = (scope: RunScope) => {
    const id = scope.run.sessions[0]
    return id === undefined
      ? Effect.fail(failed(AgentMessages.text("run.noSession")))
      : sessions.own(id).pipe(Effect.mapError(() => failed(AgentMessages.text("run.sessionLost"))))
  }

  /** The session a run of `document` opens, with what it listens to: read now, from my agents. */
  const openFor = (scope: RunScope, document: AgentDocument) =>
    Effect.gen(function* () {
      const agents = (yield* store.current).flatMap((entry) =>
        entry.document === null ? [] : [entry.document],
      )
      const kinds = Option.getOrElse(yield* Stream.runHead(events.kinds), () => [])
      const session = yield* scope
        .openSession(sessionSpecOf(document, scope.run, listensOf(document, agents, kinds)))
        .pipe(Effect.mapError((refused) => failed(refused.message)))
      yield* scope.log(`session ${session.id}`)
      return session
    })

  const documentOrNull = (scope: RunScope) =>
    agentOf(scope).pipe(Effect.orElseSucceed((): AgentDocument | null => null))

  const kind: ActionKind = {
    kind: AGENT_KIND,
    label: AgentMessages.text("kind"),
    plural: AgentMessages.text("kindPlural"),
    // Each run is one session of Claude Code: held while Claude's limit is reached.
    alwaysOpensSession: true,
    // Its one session writes through Daive alone: in a dry run, its doors hold what it writes.
    dryRuns: true,
    editorOf: (def) => agentRoute(def.name),
    definitions: store.entries.pipe(
      Stream.map((entries) => entries.flatMap((entry) => actionDefOf(entry) ?? [])),
    ),
    // An agent also works as a subagent inside a session that works on what it is bound to.
    subagent: subagentSideOf(store, catalog),
    start: (scope) =>
      Effect.gen(function* () {
        const document = yield* agentOf(scope)
        const prompt = renderTemplate(
          document.instructions,
          scope.inputs,
          document.inputs,
          yield* variablesFor(catalog, document),
        ).text
        const since = yield* Clock.currentTimeMillis
        const session = yield* openFor(scope, document)
        yield* session.send(prompt).pipe(Effect.mapError((refused) => failed(refused.message)))
        yield* follow(scope, session, document, followFrom(since - 1, 0))
      }),
    reattach: (scope) =>
      Effect.gen(function* () {
        const session = yield* sessionOf(scope)
        const document = yield* documentOrNull(scope)
        yield* follow(scope, session, document, yield* resumeFrom(scope, session))
      }),
    resume: (scope) =>
      Effect.gen(function* () {
        const session = yield* sessionOf(scope)
        const document = yield* documentOrNull(scope)
        const from = yield* resumeFrom(scope, session)
        yield* session.send(CONTINUE).pipe(Effect.mapError((refused) => failed(refused.message)))
        yield* follow(scope, session, document, from)
      }),
    // The session of an ended run of this agent, given back by `openSession`: `message` in place of
    // the instructions, which Claude read already, then the same outputs, asked again.
    continue: (scope, message) =>
      Effect.gen(function* () {
        const document = yield* agentOf(scope)
        const session = yield* openFor(scope, document)
        const from = yield* resumeFrom(scope, session)
        yield* session.send(message).pipe(Effect.mapError((refused) => failed(refused.message)))
        yield* follow(scope, session, document, from)
      }),
    // The one repair after its checks failed: as Resume, with the core's message in its place.
    repair: (scope, message) =>
      Effect.gen(function* () {
        const session = yield* sessionOf(scope)
        const document = yield* documentOrNull(scope)
        const from = yield* resumeFrom(scope, session)
        yield* session.send(message).pipe(Effect.mapError((refused) => failed(refused.message)))
        yield* follow(scope, session, document, from)
      }),
  }
  return kind
})

/** Registers the `agent` kind for as long as the plugin is loaded. */
export const registerAgentKind = Effect.gen(function* () {
  const catalog = yield* Catalog
  const kind = yield* makeAgentKind
  yield* catalog.registerActionKind(kind)
})
