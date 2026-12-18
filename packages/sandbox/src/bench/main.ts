/**
 * `pnpm bench`: the server measured on the base `heavy`, in this process, on a temporary home
 * (`SandboxTestApp`), never the real Claude Code. Each pass reads the long conversation again
 * (`WatchSession`), and has three sessions write `writing` at once; the run keeps the median of
 * its passes, says it against `BUDGETS.server`, and with `--save <file>` keeps it, with
 * `--against <file>` compares it with a kept one and fails beyond 25 %. The files stay on this
 * machine; the commit is the one of the folder it runs from. Not published (`tsconfig.build.json`).
 */
import { readFileSync, writeFileSync } from "node:fs"
import { cpus } from "node:os"
import { isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import type { SessionEntry } from "@daive/sdk/contracts"
import { Effect, Fiber, Stream } from "effect"
import { HEAVY, HEAVY_ONE_TURN_TITLE, type HeavyShape, READY_WORKSPACE } from "../server/index.ts"
import { coreClient, SandboxTestApp, sandboxClient } from "../testing/index.ts"
import {
  type BenchFile,
  decodeBenchFile,
  gapsOf,
  mediansOf,
  type Pass,
  reportOf,
} from "./report.ts"

/** The conversation the writers play, and what they are sent. */
const WRITING = "writing"
const MESSAGE = "Fix the flaky invoice test."
/** How many sessions write at once. */
const WRITERS = 3
/** The pace of the scripted Claude Code while they write: a sandbox's. */
const PACE_MS = 400
/** No step of a pass takes longer. */
const PASS_TIMEOUT = "120 seconds"

/** What a pass runs on. */
export interface PassOptions {
  /** The project whose sandbox it runs. */
  readonly project: string
  /** The long past of `heavy`; `HEAVY` by default. */
  readonly heavy?: HeavyShape
  /** The pace of the writers' Claude Code, in milliseconds. */
  readonly pace?: number
  /** Collects the garbage before a reading of the heap, when the process can. */
  readonly collect?: () => void
}

/** The heap in use, in megabytes, after `collect`. */
const heapMb = (collect: () => void) => {
  collect()
  return process.memoryUsage().heapUsed / 1_000_000
}

/** The bytes of `value` as the client received it, in JSON. */
const sizeOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value))

/** One pass: a new sandbox on the base `heavy`, read and written as `pnpm bench` says. */
export const benchPass = (options: PassOptions): Effect.Effect<Pass> => {
  const heavy = options.heavy ?? HEAVY
  const collect = options.collect ?? (() => {})
  return Effect.gen(function* () {
    const core = yield* coreClient
    const sandbox = yield* sandboxClient

    // The long conversation, read once: the server loads it from the transcript, then sends it.
    const held = yield* core.WatchSessions().pipe(Stream.runHead)
    const long =
      held._tag === "Some"
        ? held.value.find((session) => session.title === HEAVY_ONE_TURN_TITLE)
        : undefined
    if (long === undefined) return yield* Effect.die(new Error("heavy has no long conversation"))
    const heapBefore = heapMb(collect)
    const replayStart = performance.now()
    yield* core.WatchSession({ id: long.id }).pipe(Stream.take(heavy.entries), Stream.runDrain)
    const replayMs = performance.now() - replayStart
    const heapGrowthMb = Math.max(0, heapMb(collect) - heapBefore)

    // Three sessions write at once, each watched as the page watches it.
    yield* sandbox.SetPace({ pace: options.pace ?? PACE_MS })
    const entryLagsMs: Array<number> = []
    const draftLagsMs: Array<number> = []
    let bytes = 0
    const watchers: Array<Fiber.Fiber<unknown, unknown>> = []
    const drafts: Array<Fiber.Fiber<unknown, unknown>> = []
    const writers: Array<string> = []
    for (let index = 0; index < WRITERS; index++) {
      yield* sandbox.PlayConversation({ conversation: WRITING })
      const session = yield* core.CreateSession({
        workspace: READY_WORKSPACE,
        title: `Bench ${index + 1}`,
      })
      writers.push(session.id)
      watchers.push(
        yield* core.WatchSession({ id: session.id }).pipe(
          Stream.tap((entry: SessionEntry) =>
            Effect.sync(() => {
              entryLagsMs.push(Date.now() - entry.at)
              bytes += sizeOf(entry)
            }),
          ),
          Stream.takeUntil((entry: SessionEntry) => entry.event._tag === "TurnFinished"),
          Stream.runDrain,
          Effect.forkChild,
        ),
      )
      drafts.push(
        yield* core.WatchSessionDraft({ id: session.id }).pipe(
          Stream.runForEach((draft) =>
            Effect.sync(() => {
              bytes += sizeOf(draft)
              if (draft !== null) draftLagsMs.push(Date.now() - draft.at)
            }),
          ),
          Effect.forkChild,
        ),
      )
    }
    const writeStart = performance.now()
    for (const id of writers) yield* core.SendToSession({ id, text: MESSAGE })
    for (const watcher of watchers) yield* Fiber.join(watcher)
    const writeSeconds = Math.max(0.001, (performance.now() - writeStart) / 1000)
    for (const draft of drafts) yield* Fiber.interrupt(draft)
    for (const id of writers) yield* core.CloseSession({ id, worktree: "keep" })

    return {
      replayMs,
      heapGrowthMb,
      entryLagsMs,
      draftLagsMs,
      bytesPerSecond: bytes / writeSeconds,
    } satisfies Pass
  }).pipe(
    Effect.timeout(PASS_TIMEOUT),
    Effect.provide(SandboxTestApp({ project: options.project, seed: "heavy", heavy })),
    Effect.scoped,
    Effect.orDie,
  )
}

/** The garbage collector of this process, opened to the bench; nothing when Node refuses. */
const collector = (): (() => void) => {
  try {
    setFlagsFromString("--expose-gc")
    const gc: unknown = runInNewContext("gc")
    return typeof gc === "function" ? () => gc() : () => {}
  } catch {
    return () => {}
  }
}

/** The commit of the checkout at `root`, read from its files; `null` when there is none. */
export const commitAt = (root: string): string | null => {
  const read = (file: string) => {
    try {
      return readFileSync(file, "utf8").trim()
    } catch {
      return null
    }
  }
  let gitDir = join(root, ".git")
  const pointer = read(gitDir)
  if (pointer?.startsWith("gitdir:") === true) {
    const target = pointer.slice("gitdir:".length).trim()
    gitDir = isAbsolute(target) ? target : resolve(root, target)
  }
  const head = read(join(gitDir, "HEAD"))
  if (head === null) return null
  if (!head.startsWith("ref:")) return head
  const ref = head.slice("ref:".length).trim()
  const common = read(join(gitDir, "commondir"))
  const commonDir = common === null ? gitDir : resolve(gitDir, common)
  const loose = read(join(gitDir, ref)) ?? read(join(commonDir, ref))
  if (loose !== null) return loose
  const packed = read(join(commonDir, "packed-refs")) ?? ""
  return (
    packed
      .split("\n")
      .find((line) => line.endsWith(` ${ref}`))
      ?.split(" ")[0] ?? null
  )
}

const USAGE = `Usage: node main.ts --project <folder> [--passes <n>] [--save <file>] [--against <file>]
The server on the base heavy, in this process, for the project <folder>; the median of its passes
(3 by default). pnpm bench names the repository's smallest example.`

/** `pnpm bench`: its passes, its report, and its code (1 beyond 25 % worse than `--against`). */
const main = async (argv: ReadonlyArray<string>): Promise<number> => {
  let values: ReturnType<typeof parse>["values"]
  try {
    values = parse(argv).values
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`)
    return 2
  }
  const passes = Number(values.passes ?? "3")
  if (!Number.isInteger(passes) || passes < 1) {
    console.error(`--passes takes a whole number from 1.\n${USAGE}`)
    return 2
  }
  const against = values.against === undefined ? null : readFileSync(values.against, "utf8")
  const before = against === null ? null : decodeBenchFile(against)
  if (typeof before === "string") {
    console.error(`${values.against} is not a saved bench: ${before}`)
    return 2
  }
  if (values.project === undefined) {
    console.error(`--project names the project whose sandbox is measured.\n${USAGE}`)
    return 2
  }
  const project = resolve(values.project)
  const collect = collector()
  const results: Array<Pass> = []
  for (let pass = 1; pass <= passes; pass++) {
    console.log(`Pass ${pass} of ${passes}…`)
    results.push(await Effect.runPromise(benchPass({ project, collect })))
  }
  const medians = mediansOf(results)
  const gaps = before === null ? null : gapsOf(medians, before.medians)
  console.log(`\n${reportOf(medians, gaps)}`)
  if (values.save !== undefined) {
    const saved: BenchFile = {
      version: 1,
      commit: commitAt(process.cwd()),
      node: process.version,
      cpu: cpus()[0]?.model ?? "unknown",
      medians,
    }
    writeFileSync(values.save, `${JSON.stringify(saved, null, 2)}\n`)
    console.log(`\nSaved in ${values.save}.`)
  }
  return gaps?.some((gap) => gap.worse) === true ? 1 : 0
}

const parse = (argv: ReadonlyArray<string>) =>
  parseArgs({
    args: [...argv],
    strict: true,
    options: {
      passes: { type: "string" },
      save: { type: "string" },
      against: { type: "string" },
      project: { type: "string" },
    },
  })

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2))
}
