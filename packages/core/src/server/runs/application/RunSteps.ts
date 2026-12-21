import { join } from "node:path"
import {
  keyedDiff,
  Refused,
  RunMessages,
  type RunStepHead,
  type RunStepRead,
  type RunStepsChange,
  type RunStepValues,
  type RunStepView,
  STEP_HEAD_BYTES,
  STEP_VALUES_LINE_BYTES,
  STEP_VALUES_RUN_BYTES,
  StepTooLarge,
  stepViewsOf,
  type Text,
  type TrustedValue,
} from "@daive/sdk/contracts"
import { Context, Effect, FileSystem, Layer, Semaphore, Stream, SubscriptionRef } from "effect"
import { Home, Redactor } from "../../platform/index.ts"
import { lineBytes, readJournal, valuesIn } from "../domain/stepJournal.ts"
import { RUNS_FOLDER } from "./RunStore.ts"

/** The end of the name of a step journal: `runs/<run>.steps.jsonl`. */
export const STEPS_SUFFIX = ".steps.jsonl"

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const NO_HEADS: ReadonlyMap<string, RunStepHead> = new Map()

/** What is known of a journal while the server runs, read once from its file. */
interface Journal {
  /** The bytes its lines of values take. */
  valuesBytes: number
  /** Why it cannot be read; nothing more is written in it then. */
  broken: Text | null
}

/** `value` with each of its strings passed through `scrub`, keys aside. */
const scrubbedDeep = (value: unknown, scrub: (text: string) => string): unknown => {
  if (typeof value === "string") return scrub(value)
  if (Array.isArray(value)) return value.map((item) => scrubbedDeep(item, scrub))
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, scrubbedDeep(item, scrub)]),
    )
  }
  return value
}

/** Two views that show the same. */
const sameView = (a: RunStepView, b: RunStepView) =>
  a === b || JSON.stringify(a) === JSON.stringify(b)

/**
 * The step journals of runs, `runs/<run>.steps.jsonl`, on the model of `RunLog`: a file written
 * at its end only, each line scrubbed of the vault's values, the heads kept in memory by key. Two
 * kinds of line (`StepLine`): a head at each change of a step, and its values, once as it begins
 * and once as it ends. Only a head `sending` is forced to the disk. Read again at start: a
 * truncated last line is dropped, and a line of a version it does not know leaves the journal
 * `broken`, which fails its run (`Launcher`). Its values are read on demand.
 */
export class RunSteps extends Context.Service<
  RunSteps,
  {
    /** The heads of every run that has some, by run then by key. */
    readonly heads: SubscriptionRef.SubscriptionRef<
      ReadonlyMap<string, ReadonlyMap<string, RunStepHead>>
    >
    /** Why the journal of `run` cannot be read; `null` when it can (or it has none). */
    readonly broken: (run: string) => Effect.Effect<Text | null>
    /** Every head of `run`; refused when its journal cannot be read. */
    readonly all: (run: string) => Effect.Effect<ReadonlyMap<string, RunStepHead>, Refused>
    /** Writes a head: on disk when it returns, forced there for `sending`. Over 4 KiB, it dies. */
    readonly put: (run: string, head: RunStepHead) => Effect.Effect<void, Refused>
    /** Writes the values of one side of a step; over its limits, `StepTooLarge`. */
    readonly values: (
      run: string,
      key: string,
      side: "inputs" | "outputs",
      values: Readonly<Record<string, TrustedValue>>,
    ) => Effect.Effect<void, StepTooLarge | Refused>
    /** The values of the step `key` of `run`, the last of each side; `{}` when none. */
    readonly valuesOf: (run: string, key: string) => Effect.Effect<RunStepValues, Refused>
    /** The head of the step `key` and its values; refused for a step it does not have. */
    readonly read: (run: string, key: string) => Effect.Effect<RunStepRead, Refused>
    /** The heads of `run` as served: a reset at once, then each change by key. */
    readonly watch: (run: string) => Stream.Stream<RunStepsChange, Refused>
    /** Deletes the journal of a purged run. */
    readonly forget: (run: string) => Effect.Effect<void>
  }
>()("@daive/core/server/runs/RunSteps") {
  static readonly layer = Layer.effect(
    RunSteps,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* Home
      const redactor = yield* Redactor
      const folder = yield* home.folder(RUNS_FOLDER)
      const pathOf = (run: string) => join(folder, `${run}${STEPS_SUFFIX}`)
      const lock = yield* Semaphore.make(1)
      const journals = new Map<string, Journal>()
      const heads = yield* SubscriptionRef.make<
        ReadonlyMap<string, ReadonlyMap<string, RunStepHead>>
      >(new Map())

      const setHeads = (run: string, of: ReadonlyMap<string, RunStepHead> | null) =>
        SubscriptionRef.update(heads, (all) => {
          const next = new Map(all)
          if (of === null || of.size === 0) next.delete(run)
          else next.set(run, of)
          return next
        })

      /**
       * The journal of `run`, read once from its file: its complete lines, a truncated last one
       * cut from the file so that the next line starts clean.
       */
      const load = (run: string) =>
        Effect.gen(function* () {
          const known = journals.get(run)
          if (known !== undefined) return known
          const bytes = yield* fs
            .readFile(pathOf(run))
            .pipe(Effect.orElseSucceed(() => new Uint8Array()))
          const keep = bytes.lastIndexOf(10) + 1
          if (keep < bytes.length) {
            yield* fs
              .truncate(pathOf(run), keep)
              .pipe(
                Effect.catch((error) =>
                  Effect.logWarning(`The steps of run ${run} could not be cut`, error.reason._tag),
                ),
              )
          }
          const read = readJournal(decoder.decode(bytes.subarray(0, keep)))
          const journal: Journal = { valuesBytes: read.valuesBytes, broken: read.broken }
          journals.set(run, journal)
          yield* setHeads(run, read.heads)
          return journal
        })

      /** The journal of `run`, refused when it cannot be read. */
      const readable = (run: string) =>
        Effect.flatMap(load(run), (journal) =>
          journal.broken === null
            ? Effect.succeed(journal)
            : Effect.fail(new Refused({ message: journal.broken })),
        )

      /** `line` at the end of the journal of `run`, forced to the disk when `force`. */
      const append = (run: string, line: string, force: boolean) => {
        const bytes = encoder.encode(`${line}\n`)
        return force
          ? Effect.scoped(
              Effect.gen(function* () {
                const file = yield* fs.open(pathOf(run), { flag: "a" })
                yield* file.writeAll(bytes)
                yield* file.sync
              }),
            ).pipe(Effect.orDie)
          : fs.writeFile(pathOf(run), bytes, { flag: "a" }).pipe(Effect.orDie)
      }

      /** A line as written: its strings scrubbed of the vault's values. */
      const lineOf = (line: object) =>
        Effect.map(redactor.scrubber, (scrub) => JSON.stringify(scrubbedDeep(line, scrub)))

      // Every journal there is, read at start: the tree of the work shows their steps at once.
      const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed(() => []))
      for (const name of names) {
        if (name.endsWith(STEPS_SUFFIX)) yield* load(name.slice(0, -STEPS_SUFFIX.length))
      }

      const headsOf = (run: string) =>
        Effect.map(SubscriptionRef.get(heads), (all) => all.get(run) ?? NO_HEADS)

      const broken = Effect.fn("runs.RunSteps.broken")(function* (run: string) {
        return (yield* load(run)).broken
      }, lock.withPermits(1))

      const all = Effect.fn("runs.RunSteps.all")(function* (run: string) {
        yield* readable(run)
        return yield* headsOf(run)
      }, lock.withPermits(1))

      const put = Effect.fn("runs.RunSteps.put")(function* (run: string, head: RunStepHead) {
        yield* readable(run)
        const line = yield* lineOf({ v: 1, key: head.key, head })
        if (lineBytes(line) > STEP_HEAD_BYTES) {
          return yield* Effect.die(new Error(`The head of step "${head.key}" is over 4 KiB.`))
        }
        yield* append(run, line, head.state === "sending")
        const written = JSON.parse(line) as { readonly head: RunStepHead }
        const before = yield* headsOf(run)
        const next = new Map(before)
        next.set(head.key, written.head)
        yield* setHeads(run, next)
      }, lock.withPermits(1))

      const values = Effect.fn("runs.RunSteps.values")(function* (
        run: string,
        key: string,
        side: "inputs" | "outputs",
        given: Readonly<Record<string, TrustedValue>>,
      ) {
        const journal = yield* readable(run)
        const line = yield* lineOf({ v: 1, key, values: { [side]: given } })
        const bytes = lineBytes(line)
        if (bytes > STEP_VALUES_LINE_BYTES) {
          return yield* new StepTooLarge({
            message: RunMessages.text("steps.tooLarge", { key, max: "256 KiB" }),
          })
        }
        if (journal.valuesBytes + bytes > STEP_VALUES_RUN_BYTES) {
          return yield* new StepTooLarge({
            message: RunMessages.text("steps.runTooLarge", { max: "32 MiB" }),
          })
        }
        yield* append(run, line, false)
        journal.valuesBytes += bytes
      }, lock.withPermits(1))

      const valuesOf = Effect.fn("runs.RunSteps.valuesOf")(function* (run: string, key: string) {
        yield* readable(run)
        const text = yield* fs.readFile(pathOf(run)).pipe(
          Effect.map((bytes) => decoder.decode(bytes)),
          Effect.orElseSucceed(() => ""),
        )
        return valuesIn(text, key)
      }, lock.withPermits(1))

      const read = Effect.fn("runs.RunSteps.read")(function* (run: string, key: string) {
        const head = (yield* all(run)).get(key)
        if (head === undefined) {
          return yield* new Refused({ message: RunMessages.text("steps.unknownStep", { key }) })
        }
        return { head, values: yield* valuesOf(run, key) }
      })

      const watch = (run: string): Stream.Stream<RunStepsChange, Refused> =>
        Stream.unwrap(
          Effect.gen(function* () {
            yield* lock.withPermits(1)(readable(run))
            let sent: ReadonlyMap<string, RunStepView> | null = null
            return SubscriptionRef.changes(heads).pipe(
              Stream.map((every) => every.get(run) ?? NO_HEADS),
              Stream.changesWith((a, b) => a === b),
              Stream.map((now): RunStepsChange | null => {
                const views = stepViewsOf(now)
                const change: RunStepsChange | null =
                  sent === null
                    ? { reset: true, put: [...views.values()], gone: [] }
                    : keyedDiff(sent, views, sameView)
                if (change !== null) sent = views
                return change
              }),
              Stream.filter((change): change is RunStepsChange => change !== null),
            )
          }),
        )

      const forget = Effect.fn("runs.RunSteps.forget")(function* (run: string) {
        journals.delete(run)
        yield* setHeads(run, null)
        yield* fs
          .remove(pathOf(run), { force: true })
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning(`The steps of run ${run} could not be removed`, error.reason._tag),
            ),
          )
      }, lock.withPermits(1))

      return RunSteps.of({ heads, broken, all, put, values, valuesOf, read, watch, forget })
    }),
  )
}
