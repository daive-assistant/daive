import { join } from "node:path"
import { type LogChunk, Refused, RunMessages } from "@daive/sdk/contracts"
import { Context, Effect, FileSystem, Layer, PubSub, Semaphore, Stream } from "effect"
import { Home, Redactor } from "../../platform/index.ts"
import { bodyTextOf, noteTextOf } from "../domain/logLines.ts"
import { RUNS_FOLDER } from "./RunStore.ts"

/** What a run prints stops growing its log past this many bytes , with a marker line. */
export const LOG_CAP = 1024 * 1024
/** The last line of what a run printed once its log reached `LOG_CAP`. Plain ASCII. */
export const LOG_CUT_MARK = "\n[log cut at 1 MiB]\n"
/** The room past `LOG_CAP` that Daive's own lines (`RunLog.note`) still have: 64 KiB. */
export const NOTES_ROOM = 64 * 1024

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** What is known of a log while the server runs, read once from its file. */
interface LogState {
  size: number
  /** It ends a line (or is empty). */
  atLineStart: boolean
  /** What the run prints no longer reaches it. */
  cut: boolean
}

/**
 * The logs of runs: `runs/<id>.log`, scrubbed of secrets. What a run prints is capped at
 * `LOG_CAP` bytes; Daive's own lines go on `NOTES_ROOM` past it, and no printed line reads as one
 * of them. Read from a byte offset, then followed as it grows.
 */
export class RunLog extends Context.Service<
  RunLog,
  {
    /** What the run printed; dropped once the log reached `LOG_CAP`. */
    readonly append: (run: string, chunk: string) => Effect.Effect<void>
    /**
     * A line of Daive's own (`[daive] <line>`), kept past `LOG_CAP` too: `false` when the log has
     * no room left for it at all, and nothing is written.
     */
    readonly note: (run: string, line: string) => Effect.Effect<boolean>
    /** The log from `from` (a byte offset), then each chunk as it comes. */
    readonly watch: (run: string, from: number) => Stream.Stream<LogChunk, Refused>
    /**
     * The whole log as it is now (scrubbed, at most `LOG_CAP` + `NOTES_ROOM` bytes); empty when
     * there is none.
     */
    readonly read: (run: string) => Effect.Effect<string>
    /** Its last `last` characters at most; `""` without a log. */
    readonly tail: (run: string, last: number) => Effect.Effect<string>
    /** Deletes the log of a purged run. */
    readonly forget: (run: string) => Effect.Effect<void>
  }
>()("@daive/core/server/runs/RunLog") {
  static readonly layer = Layer.effect(
    RunLog,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* Home
      const redactor = yield* Redactor
      const folder = yield* home.folder(RUNS_FOLDER)
      const pathOf = (run: string) => join(folder, `${run}.log`)
      const appended = yield* PubSub.unbounded<{ readonly run: string; readonly chunk: LogChunk }>()
      /** Each log's state, read once, then kept. */
      const states = new Map<string, LogState>()
      const stateOf = (run: string) =>
        Effect.gen(function* () {
          const known = states.get(run)
          if (known !== undefined) return known
          const bytes = yield* fs
            .readFile(pathOf(run))
            .pipe(Effect.orElseSucceed(() => new Uint8Array()))
          const state: LogState = {
            size: bytes.length,
            atLineStart: bytes.length === 0 || bytes[bytes.length - 1] === 10,
            cut: bytes.length >= LOG_CAP,
          }
          states.set(run, state)
          return state
        })
      const lock = yield* Semaphore.make(1)

      /** `bytes` at the end of the log of `run`, told to those who follow it. */
      const write = (run: string, state: LogState, bytes: Uint8Array) =>
        Effect.gen(function* () {
          yield* fs.writeFile(pathOf(run), bytes, { flag: "a" }).pipe(Effect.orDie)
          const offset = state.size
          state.size += bytes.length
          if (bytes.length > 0) state.atLineStart = bytes[bytes.length - 1] === 10
          yield* PubSub.publish(appended, { run, chunk: { offset, text: decoder.decode(bytes) } })
        })

      const append = Effect.fn("runs.RunLog.append")(function* (run: string, chunk: string) {
        const state = yield* stateOf(run)
        if (state.cut || chunk === "") return
        const scrubbed = encoder.encode(bodyTextOf(yield* redactor.scrub(chunk), state.atLineStart))
        const room = LOG_CAP - state.size
        if (scrubbed.length <= room) return yield* write(run, state, scrubbed)
        // Daive's own lines may have taken the room: the mark still says where the printing stops.
        state.cut = true
        const kept = scrubbed.slice(0, Math.max(0, room - LOG_CUT_MARK.length))
        yield* write(run, state, new Uint8Array([...kept, ...encoder.encode(LOG_CUT_MARK)]))
      }, lock.withPermits(1))

      const note = Effect.fn("runs.RunLog.note")(function* (run: string, line: string) {
        const state = yield* stateOf(run)
        const bytes = encoder.encode(noteTextOf(yield* redactor.scrub(line), state.atLineStart))
        // The room of the mark that may still cut what the run prints stays its own.
        const end = LOG_CAP + NOTES_ROOM - (state.cut ? 0 : LOG_CUT_MARK.length)
        if (state.size + bytes.length > end) return false
        yield* write(run, state, bytes)
        return true
      }, lock.withPermits(1))

      const watch = (run: string, from: number): Stream.Stream<LogChunk, Refused> =>
        Stream.unwrap(
          Effect.gen(function* () {
            const live = yield* PubSub.subscribe(appended)
            const content = yield* fs
              .readFile(pathOf(run))
              .pipe(Effect.orElseSucceed(() => new Uint8Array()))
            const start = Math.max(0, Math.min(from, content.length))
            const past: ReadonlyArray<LogChunk> =
              start < content.length
                ? [{ offset: start, text: decoder.decode(content.slice(start)) }]
                : []
            const end = content.length
            return Stream.concat(
              Stream.fromIterable(past),
              Stream.fromSubscription(live).pipe(
                Stream.filter((it) => it.run === run && it.chunk.offset >= end),
                Stream.map((it) => it.chunk),
              ),
            )
          }),
        ).pipe(
          Stream.catchCause(() =>
            Stream.fail(new Refused({ message: RunMessages.text("unknown", { id: run }) })),
          ),
        )

      const read = Effect.fn("runs.RunLog.read")(function* (run: string) {
        return yield* fs.readFile(pathOf(run)).pipe(
          Effect.map((bytes) => decoder.decode(bytes)),
          Effect.orElseSucceed(() => ""),
        )
      })

      const tail = Effect.fn("runs.RunLog.tail")(function* (run: string, last: number) {
        return yield* fs.readFile(pathOf(run)).pipe(
          Effect.map((bytes) => {
            const text = decoder.decode(bytes)
            const count = Math.max(0, Math.floor(last))
            if (count === 0) return ""
            const chars = Array.from(text)
            return chars.length <= count ? text : chars.slice(-count).join("")
          }),
          Effect.orElseSucceed(() => ""),
        )
      })

      const forget = Effect.fn("runs.RunLog.forget")(function* (run: string) {
        states.delete(run)
        yield* fs
          .remove(pathOf(run), { force: true })
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning(`The log of run ${run} could not be removed`, error.reason._tag),
            ),
          )
      }, lock.withPermits(1))

      return RunLog.of({ append, note, watch, read, tail, forget })
    }),
  )
}
