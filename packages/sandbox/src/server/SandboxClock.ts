import { join } from "node:path"
import type { Clock } from "effect"
import { Duration, Effect, FileSystem, Option, Schema } from "effect"

/**
 * Where a sandbox keeps how far its clock was moved on: `<home>/sandbox-clock.json`, read again
 * when it starts on the same home, so that its time never goes back. A new home starts from zero.
 */
export const SANDBOX_CLOCK_FILE = "sandbox-clock.json"

export const SandboxClockFile = Schema.Struct({
  version: Schema.Literal(1),
  offsetMs: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
})
export type SandboxClockFile = typeof SandboxClockFile.Type

const decodeFile = Schema.decodeUnknownOption(Schema.fromJsonString(SandboxClockFile))
const encodeFile = Schema.encodeSync(Schema.fromJsonString(SandboxClockFile))

/** The milliseconds of `by`, when it is a duration of zero or more; `null` otherwise. Pure. */
export const advanceOf = (by: Duration.Input): number | null => {
  const duration = Duration.fromInput(by)
  if (Option.isNone(duration)) return null
  const ms = Duration.toMillis(duration.value)
  return Number.isFinite(ms) && ms >= 0 ? ms : null
}

/**
 * A sandbox's clock: the true time plus how far it was moved on, which only grows. It wraps
 * Effect's `Clock` for the whole sandbox (`clockOf`): the time it says moves, never how long a
 * sleep lasts nor the monotonic time.
 */
export class SandboxClock {
  private offset: number
  private readonly file: string

  constructor(file: string, offset: number) {
    this.file = file
    this.offset = offset
  }

  /** How far the clock was moved on, in milliseconds. */
  get offsetMs(): number {
    return this.offset
  }

  /** `base` with this sandbox's time: what the services read as now. */
  clockOf(base: Clock.Clock): Clock.Clock {
    const millis = () => base.currentTimeMillisUnsafe() + this.offset
    const nanos = () => base.currentTimeNanosUnsafe() + BigInt(this.offset) * 1_000_000n
    return {
      currentTimeMillisUnsafe: millis,
      currentTimeMillis: Effect.sync(millis),
      currentTimeNanosUnsafe: nanos,
      currentTimeNanos: Effect.sync(nanos),
      monotonicTimeNanosUnsafe: () => base.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: base.monotonicTimeNanos,
      sleep: (duration) => base.sleep(duration),
    }
  }

  /** Moves the clock on by `ms` and keeps it. */
  advance(ms: number): Effect.Effect<void, never, FileSystem.FileSystem> {
    return Effect.suspend(() => {
      this.offset += Math.max(0, ms)
      const text = `${encodeFile({ version: 1, offsetMs: this.offset })}\n`
      const file = this.file
      return Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* fs
          .writeFileString(file, text)
          .pipe(Effect.catch((error) => Effect.logError("The sandbox's clock was not kept", error)))
      })
    })
  }

  /** The clock of the home `directory`, moved on as far as it was. */
  static open(directory: string): Effect.Effect<SandboxClock, never, FileSystem.FileSystem> {
    return Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const file = join(directory, SANDBOX_CLOCK_FILE)
      const text = yield* Effect.option(fs.readFileString(file))
      const kept = Option.flatMap(text, decodeFile)
      return new SandboxClock(file, Option.isSome(kept) ? kept.value.offsetMs : 0)
    })
  }
}
