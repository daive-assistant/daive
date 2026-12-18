import {
  AssistantText,
  AssistantThinking,
  ToolResult,
  ToolUse,
  UserMessage,
} from "@daive/sdk/contracts"
import { Effect, Schema } from "effect"
import type { FileSpec, Home, HomeFileTooNew } from "../../../platform/index.ts"

/**
 * What the scripted Claude Code keeps of the sessions it played, in `<home>/claude-code.json` v1:
 * what a real Claude Code keeps in its own transcripts, so that a restart reads the conversation
 * again and asks again what a restart cut.
 */
export const PLAYED_FILE_NAME = "claude-code.json"
export const PLAYED_FILE_VERSION = 1

/** How many events of a conversation are kept: the latest. */
export const TRANSCRIPT_KEPT = 500

/** How many entries of a subagent's thread are kept: the latest. */
export const THREAD_KEPT = 500

/** How much of what a command printed is kept: the end, in characters. */
export const OUTPUT_KEPT = 8_192

/** What a transcript holds: what the person wrote, what Claude thought and said, the tools it called. */
export const TranscriptEvent = Schema.Union([
  UserMessage,
  AssistantText,
  AssistantThinking,
  ToolUse,
  ToolResult,
])
export type TranscriptEvent = typeof TranscriptEvent.Type

/** An ask still open when its process closed: asked again by the next message after a restart. */
export const OpenAsk = Schema.Struct({
  /** The turn it belongs to (from 0) and the message that turn answers. */
  turn: Schema.Number,
  message: Schema.String,
  /** Where the ask stands among the steps of its turn. */
  cursor: Schema.Array(Schema.Union([Schema.Number, Schema.String])),
  answers: Schema.NullOr(Schema.String),
})
export type OpenAsk = typeof OpenAsk.Type

/** What a command printed: the end of it, and how many bytes it printed in all. */
export const PlayedOutput = Schema.Struct({
  text: Schema.String,
  bytes: Schema.Number,
})
export type PlayedOutput = typeof PlayedOutput.Type

/** `before`, and `text` printed after it. */
export const keptOutput = (before: PlayedOutput | undefined, text: string): PlayedOutput => ({
  text: `${before?.text ?? ""}${text}`.slice(-OUTPUT_KEPT),
  bytes: (before?.bytes ?? 0) + new TextEncoder().encode(text).length,
})

export const PlayedSession = Schema.Struct({
  id: Schema.String,
  cwd: Schema.String,
  title: Schema.String,
  /** The conversation it plays. */
  conversation: Schema.String,
  /** How many messages it answered in that conversation: the next one answers turn `turn`. */
  turn: Schema.Number,
  transcript: Schema.Array(TranscriptEvent),
  /**
   * How many answers it gave over all its processes: the total a resumed process carries on from,
   * as Claude Code saves one in its transcript.
   */
  answered: Schema.optionalKey(Schema.Number),
  open: Schema.NullOr(OpenAsk),
  /**
   * What each subagent did, by task, as Claude Code keeps it beside the transcript: what Claude
   * asked it (a `UserMessage`), then what it said and called.
   */
  threads: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(TranscriptEvent))),
  /** What each command printed, by task. */
  outputs: Schema.optionalKey(Schema.Record(Schema.String, PlayedOutput)),
  /** Epoch milliseconds. */
  updatedAt: Schema.Number,
})
export type PlayedSession = typeof PlayedSession.Type

export const PlayedFile = Schema.Struct({
  version: Schema.Literal(PLAYED_FILE_VERSION),
  sessions: Schema.Array(PlayedSession),
})
export type PlayedFile = typeof PlayedFile.Type

export const PLAYED_FILE_SPEC: FileSpec<PlayedFile, typeof PlayedFile.Encoded> = {
  schema: PlayedFile,
  version: PLAYED_FILE_VERSION,
  empty: { version: PLAYED_FILE_VERSION, sessions: [] },
}

/** The played sessions of a home. */
export interface Played {
  readonly all: Effect.Effect<ReadonlyArray<PlayedSession>>
  readonly get: (id: string) => Effect.Effect<PlayedSession | undefined>
  /** Changes the session `id`, made from `created` when it is not there yet. */
  readonly update: (
    id: string,
    created: () => PlayedSession,
    f: (session: PlayedSession) => PlayedSession,
  ) => Effect.Effect<PlayedSession>
}

/** The played sessions kept in `home`. */
export const openPlayed = (home: Home["Service"]): Effect.Effect<Played, HomeFileTooNew> =>
  Effect.gen(function* () {
    const file = yield* home.file(PLAYED_FILE_NAME, PLAYED_FILE_SPEC)
    return {
      all: Effect.map(file.read, (content) => content.sessions),
      get: (id) =>
        Effect.map(file.read, (content) => content.sessions.find((one) => one.id === id)),
      update: (id, created, f) =>
        Effect.gen(function* () {
          const content = yield* file.update((before) => {
            const after = f(before.sessions.find((one) => one.id === id) ?? created())
            const kept = {
              ...after,
              transcript: after.transcript.slice(-TRANSCRIPT_KEPT),
              ...(after.threads === undefined
                ? {}
                : {
                    threads: Object.fromEntries(
                      Object.entries(after.threads).map(([task, thread]) => [
                        task,
                        thread.slice(-THREAD_KEPT),
                      ]),
                    ),
                  }),
            }
            return {
              ...before,
              sessions: [...before.sessions.filter((one) => one.id !== id), kept],
            }
          })
          return content.sessions.find((one) => one.id === id) ?? created()
        }),
    }
  })
