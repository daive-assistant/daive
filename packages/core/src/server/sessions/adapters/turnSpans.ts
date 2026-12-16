import { Clock, Effect, Exit, type Scope, Stream, type Tracer } from "effect"
import type { Conversation } from "../ports/ClaudeCode.ts"

/** The name of the span of one turn of a process of Claude Code. */
export const TURN_SPAN = "sessions.ClaudeCode.turn"

/**
 * `conversation`, each of whose turns is a span: opened when a message is sent, as a child of
 * what sent it (the person's action, a run's step), and ended by the turn's `TurnFinished`, or when
 * the conversation closes. Its attributes are technical only: never the message, nor the answer.
 */
export const withTurnSpans = (
  conversation: Conversation,
): Effect.Effect<Conversation, never, Scope.Scope> =>
  Effect.gen(function* () {
    /** The turns asked and not finished yet, oldest first: Claude Code answers in order. */
    const pending: Array<Tracer.Span> = []
    const endAll = (exit: Exit.Exit<unknown, unknown>) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeNanos
        for (const span of pending.splice(0)) span.end(now, exit)
      })
    yield* Effect.addFinalizer(() => endAll(Exit.interrupt()))
    return {
      ...conversation,
      send: (text) =>
        Effect.gen(function* () {
          const span = yield* Effect.makeSpan(TURN_SPAN, {
            kind: "client",
            attributes: { "message.chars": text.length },
          })
          pending.push(span)
          yield* conversation.send(text)
        }),
      events: conversation.events.pipe(
        Stream.tap((event) =>
          Effect.gen(function* () {
            if (event._tag !== "TurnFinished") return
            const span = pending.shift()
            if (span === undefined) return
            if (event.durationMs !== null) span.attribute("turn.durationMs", event.durationMs)
            if (event.costUsd !== null) span.attribute("turn.costUsd", event.costUsd)
            if (event.limit !== undefined) span.attribute("turn.limit", event.limit)
            if (event.stopped === true) span.attribute("turn.stopped", true)
            span.end(
              yield* Clock.currentTimeNanos,
              event.error === null ? Exit.void : Exit.fail({ _tag: "TurnFailed" }),
            )
          }),
        ),
        Stream.onExit((exit) => endAll(exit)),
      ),
    } satisfies Conversation
  })
