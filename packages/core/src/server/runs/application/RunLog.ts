import { join } from "node:path"
import { type LogChunk, Refused, RunMessages } from "@daive/sdk/contracts"
import { Context, Effect, FileSystem, Layer, PubSub, Semaphore, Stream } from "effect"
import { Home, Redactor } from "../../platform/index.ts"
import { RUNS_FOLDER } from "./RunStore.ts"

/** A run's log stops growing past this many bytes , with a marker line. */
export const LOG_CAP = 1024 * 1024
/** The last line of a log that reached `LOG_CAP`. Plain ASCII. */
export const LOG_CUT_MARK = "\n[log cut at 1 MiB]\n"

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/**
 * The logs of runs: `runs/<id>.log`, scrubbed of secrets, capped at `LOG_CAP` bytes. Read from a
 * byte offset, then followed as it grows.
 */
export class RunLog extends Context.Service<
  RunLog,
  {
    readonly append: (run: string, chunk: string) => Effect.Effect<void>
    /** The log from `from` (a byte offset), then each chunk as it comes. */
    readonly watch: (run: string, from: number) => Stream.Stream<LogChunk, Refused>
    /** The whole log as it is now (scrubbed, at most `LOG_CAP` bytes); empty when there is none. */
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
      /** Each log's size, read once, then kept. */
      const sizes = new Map<string, number>()
      const sizeOf = (run: string) =>
        Effect.gen(function* () {
          const known = sizes.get(run)
          if (known !== undefined) return known
          const size = yield* fs.stat(pathOf(run)).pipe(
            Effect.map((info) => Number(info.size)),
            Effect.orElseSucceed(() => 0),
          )
          sizes.set(run, size)
          return size
        })
      const lock = yield* Semaphore.make(1)

      const append = Effect.fn("runs.RunLog.append")(function* (run: string, chunk: string) {
        const size = yield* sizeOf(run)
        if (size >= LOG_CAP || chunk === "") return
        const scrubbed = encoder.encode(yield* redactor.scrub(chunk))
        const room = LOG_CAP - size
        const bytes =
          scrubbed.length <= room
            ? scrubbed
            : new Uint8Array([
                ...scrubbed.slice(0, Math.max(0, room - LOG_CUT_MARK.length)),
                ...encoder.encode(LOG_CUT_MARK),
              ])
        yield* fs.writeFile(pathOf(run), bytes, { flag: "a" }).pipe(Effect.orDie)
        sizes.set(run, size + bytes.length)
        yield* PubSub.publish(appended, {
          run,
          chunk: { offset: size, text: decoder.decode(bytes) },
        })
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
        sizes.delete(run)
        yield* fs
          .remove(pathOf(run), { force: true })
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning(`The log of run ${run} could not be removed`, error.reason._tag),
            ),
          )
      }, lock.withPermits(1))

      return RunLog.of({ append, watch, read, tail, forget })
    }),
  )
}
