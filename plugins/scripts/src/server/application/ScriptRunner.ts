import { pathToFileURL } from "node:url"
import {
  issueText,
  type LabelledRef,
  type PageReading,
  type ProjectVariable,
  Text,
  type Value,
} from "@daive/sdk/contracts"
import { ChildEnv, Redactor } from "@daive/sdk/server"
import { Cause, Context, Effect, FileSystem, Layer, Option, Path, Schema } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { ScriptMessages } from "../../messages.ts"
import type { FileFingerprint } from "../../shared/folderDigest.ts"
import { outputsOfReturned } from "../../shared/output.ts"
import {
  SCRIPT_LIMITS,
  SCRIPT_PROGRAM,
  type ScriptFile,
  VARIABLES_SCRIPT_MODULE,
} from "../../shared/script.ts"
import {
  ANSWER_FILE,
  CONTEXT_FILE,
  HARNESS_FILE,
  HARNESS_SOURCE,
  harnessAnswerOf,
  INPUT_FILE,
  ISOLATED_HOME,
  isolatedScriptEnvOf,
  mapStrings,
  type ProgramContext,
  type ScriptPlace,
  SOCKET_FILE,
  scriptEnvOf,
  stringsIn,
} from "../domain/harness.ts"
import {
  HOOKS_FILE,
  hooksSourceOf,
  LOADER_FILE,
  LOADER_SOURCE,
  modulesOf,
  runtimeModulesOf,
  VARIABLES_FILE,
  variablesProgramOf,
} from "../domain/modules.ts"
import { type ToolAnswer, type ToolAsk, ToolServer } from "../ports/ToolServer.ts"
import { pausableDeadline, runChild } from "./childRun.ts"

/**
 * How the run answers one call of its script (`daive:core`, a function of a plugin): its value, or why not
 * as an English sentence the script's author reads. The runner knows no call: it hands each one
 * over as it came, its time out of the script's timeout.
 */
export type ScriptCall = (ask: ToolAsk) => Effect.Effect<unknown, string>

/** One execution of a script: no run record, the kind keeps that. */
export interface ScriptExecution {
  /** The script's name. */
  readonly name: string
  /** What the runner reads of its `script.json`: its outputs, whether it is isolated. */
  readonly file: Pick<ScriptFile, "outputs" | "isolated">
  /** Its folder, where its `script.ts` is. */
  readonly folder: string
  /**
   * Where its modules find the project's packages from: its place in the project
   * (`scripts/<name>/`) when `folder` is a copy kept elsewhere (a test); `folder` without it.
   */
  readonly packagesFrom?: string
  /**
   * The files of its folder as approved (or as read for my own launch): the only files of the
   * folder it may load, each with that content (`domain/modules.ts`).
   */
  readonly files: ReadonlyArray<FileFingerprint>
  /** The run's checkout, made real: where the script works and its commands run. */
  readonly cwd: string
  /** The run, for the `DAIVE_*` variables. */
  readonly place: ScriptPlace
  /** By name: the first argument of its default export (`$DAIVE_INPUT`). */
  readonly inputs: Readonly<Record<string, Value>>
  /** The run's target (its first): `target` of `daive:core`. */
  readonly target: LabelledRef | null
  /** The run is a dry run: `dryRun` of `daive:core`, so that the script may hold itself back. */
  readonly dryRun?: boolean
  /** Why a page launched it for its data: `pageRun` of `daive:core`. */
  readonly pageRun?: PageReading | undefined
  /**
   * The generated modules it may import, by id (`actions` for `daive:actions`, a plugin's id for
   * `daive:<plugin>`), as files. `daive:core` is the runtime's, always there.
   */
  readonly modules: Readonly<Record<string, string>>
  /**
   * What its `daive:variables` holds, and all it holds: the variables its code was found to import,
   * as judged.
   */
  readonly variables: ReadonlyArray<Pick<ProjectVariable, "name" | "value">>
  /** How each call of the script is answered. */
  readonly call: ScriptCall
  /** Each whole line of its stdout and stderr, merged and scrubbed. */
  readonly onLog: (line: string) => Effect.Effect<void>
  /** In seconds; the time its calls wait on Daive is not counted. */
  readonly timeout: number
  /**
   * In seconds, by the wall clock, its calls' time included: the longest it may run whatever they
   * hold. `timeout` plus `SCRIPT_LIMITS.heldSecondsAtMost` without one.
   */
  readonly ceiling?: number
}

/**
 * What an execution gives back: its declared outputs, checked; the `{ target }` outputs it gave as
 * text, for the kind to hand to `Catalog.parse` (the runner knows no kind of target); and what its
 * default export returned (absent when it returned nothing), every string of it scrubbed, for the
 * kind to log what is not an output.
 */
export interface ScriptResult {
  readonly outputs: Readonly<Record<string, Value>>
  readonly unparsed: Readonly<Record<string, string>>
  readonly returned?: Value
}

/**
 * An execution that did not succeed: it threw, exited with a code other than 0, was stopped by a
 * signal or its timeout, could not start, or returned what its outputs refuse. `message` is
 * `scripts.end.*`, or the issue of an output; `exit` is how its process ended, when it had one.
 */
export class ScriptFailed extends Schema.TaggedError<ScriptFailed>()("ScriptFailed", {
  message: Text,
  exit: Schema.NullOr(
    Schema.Struct({ code: Schema.NullOr(Schema.Number), signal: Schema.NullOr(Schema.String) }),
  ),
}) {}

const failed = (message: Text, exit: ScriptFailed["exit"] = null) =>
  new ScriptFailed({ message, exit })

/** What a call is answered with when its answer died: Daive's failure, not the script's. */
const CALL_DIED = "Daive could not answer this call."

/** The runtime's own modules, found from this file's URL: Node loads them in the script's process. */
const RUNTIME_MODULES = runtimeModulesOf(import.meta.url)

/**
 * Executes one script on the harness (`domain/harness.ts`), in place: Node (the server's own)
 * imports its `script.ts` where it is, calls its default export once with `(input, daive)`, and
 * what it returns (any JSON, 1 MiB at most) gives its declared outputs. An environment
 * `ChildEnv.forScript` built (no input, no setting, no secret), the log by whole lines, scrubbed
 * and capped, a timeout that kills the process group, outputs checked.
 *
 * Its calls (`daive:core`, the generated modules) are answered on the socket `$DAIVE_TOOLS` of the
 * execution's temporary folder while it runs, by `execution.call`; a call is held as long as its
 * answer takes, and that time is not counted in the timeout, up to `execution.ceiling` by the wall
 * clock: a call it holds without awaiting it does not keep it running. The script imports the modules as
 * `daive:<id>` (Node starts with `--import` on hooks written there, `domain/modules.ts`), which also
 * load from its folder only `execution.files`, with the content approved, and refuse a file outside
 * it that is not a package.
 *
 * The process leads its own group (detached), stdin is `/dev/null`. When the main process exits,
 * the pipes get `drainGraceMs`, then the group gets SIGKILL. On timeout the group gets SIGTERM,
 * then SIGKILL after `killGraceMs`. An interruption (Stop) does the same through the scope, which
 * also closes the socket and removes the temporary folder.
 */
export class ScriptRunner extends Context.Service<
  ScriptRunner,
  {
    readonly execute: (execution: ScriptExecution) => Effect.Effect<ScriptResult, ScriptFailed>
  }
>()("@daive/plugin-scripts/ScriptRunner") {
  static readonly layer = Layer.effect(
    ScriptRunner,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const childEnv = yield* ChildEnv
      const redactor = yield* Redactor
      const toolServer = yield* ToolServer
      const nodePath = process.execPath

      const spawnFailed = (error: { readonly message: string }) =>
        failed(ScriptMessages.text("end.spawnFailed", { reason: error.message }))

      /** `value` with every string of it, keys included, scrubbed of the vault's values. */
      const scrubbed = (value: unknown) =>
        Effect.gen(function* () {
          const strings = stringsIn(value)
          const clean = yield* Effect.forEach(strings, (text) => redactor.scrub(text))
          const map = new Map(strings.map((text, index) => [text, clean[index] ?? text]))
          return mapStrings(value, (text) => map.get(text) ?? text)
        })

      const execute = Effect.fn("scripts.ScriptRunner.execute")(function* (
        execution: ScriptExecution,
      ) {
        const folder = yield* fs
          .makeTempDirectoryScoped({ prefix: "daive-script-" })
          .pipe(Effect.mapError(spawnFailed))
        const files = {
          input: path.join(folder, INPUT_FILE),
          answer: path.join(folder, ANSWER_FILE),
          tools: path.join(folder, SOCKET_FILE),
          context: path.join(folder, CONTEXT_FILE),
        }
        const context: ProgramContext = {
          program: pathToFileURL(path.join(execution.folder, SCRIPT_PROGRAM)).href,
          answer: files.answer,
          cwd: execution.cwd,
          dryRun: execution.dryRun === true,
          pageRun: execution.pageRun ?? null,
          target:
            execution.target === null
              ? null
              : {
                  kind: execution.target.kind,
                  id: execution.target.id,
                  label: execution.target.label,
                },
        }
        const modules = modulesOf(
          RUNTIME_MODULES,
          { ...execution.modules, [VARIABLES_SCRIPT_MODULE]: path.join(folder, VARIABLES_FILE) },
          (file) => pathToFileURL(file).href,
        )
        const hooks = path.join(folder, HOOKS_FILE)
        // Links resolved, as Node names the files it loads.
        const scriptFolder = yield* fs.realPath(execution.folder).pipe(Effect.mapError(spawnFailed))
        yield* Effect.all(
          [
            fs.writeFileString(files.input, JSON.stringify(execution.inputs)),
            fs.writeFileString(files.answer, ""),
            fs.writeFileString(files.context, JSON.stringify(context)),
            fs.writeFileString(path.join(folder, HARNESS_FILE), HARNESS_SOURCE),
            fs.writeFileString(path.join(folder, LOADER_FILE), LOADER_SOURCE),
            fs.writeFileString(
              path.join(folder, VARIABLES_FILE),
              variablesProgramOf(execution.variables),
            ),
            fs.writeFileString(
              hooks,
              hooksSourceOf({
                modules,
                folder: scriptFolder,
                files: Object.fromEntries(execution.files.map((one) => [one.path, one.hash])),
                packagesFrom: execution.packagesFrom ?? scriptFolder,
              }),
            ),
          ],
          { discard: true },
        ).pipe(Effect.mapError(spawnFailed))

        const seconds = execution.timeout
        const ceiling = execution.ceiling ?? seconds + SCRIPT_LIMITS.heldSecondsAtMost
        const { pause, deadline } = yield* pausableDeadline(seconds * 1000, ceiling * 1000)

        // The calls, on the execution's socket while it runs: each one held while it waits, and
        // out of the timeout.
        const answer = (ask: ToolAsk): Effect.Effect<ToolAnswer> =>
          pause(execution.call(ask)).pipe(
            Effect.map((value): ToolAnswer => ({ ok: true, value: value ?? null })),
            // An interruption stays one (the scope is closing: the socket answers "the script
            // ended"); a refusal is the call's answer; a defect is Daive's, said without its words.
            Effect.catchCause((cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.interrupt
                : Effect.succeed<ToolAnswer>({
                    ok: false,
                    error: Option.getOrElse(Cause.findErrorOption(cause), () => CALL_DIED),
                  }),
            ),
          )
        yield* toolServer.serve(files.tools, answer).pipe(Effect.mapError(spawnFailed))

        // Code nobody reviewed gets a home of its own, and no SSH agent.
        const isolatedHome =
          execution.file.isolated === true ? path.join(folder, ISOLATED_HOME) : null
        if (isolatedHome !== null) {
          yield* fs.makeDirectory(isolatedHome).pipe(Effect.mapError(spawnFailed))
        }
        const scriptEnv = childEnv.forScript(scriptEnvOf(execution.place, files))

        // The process's span: how it ended, never its inputs or its log.
        yield* Effect.annotateCurrentSpan({
          "script.name": execution.name,
          "script.isolated": isolatedHome !== null,
        })
        const end = yield* runChild({
          command: nodePath,
          args: [
            "--disable-warning=ExperimentalWarning",
            "--import",
            pathToFileURL(hooks).href,
            path.join(folder, HARNESS_FILE),
          ],
          cwd: execution.cwd,
          childEnv:
            isolatedHome === null ? scriptEnv : isolatedScriptEnvOf(scriptEnv, isolatedHome),
          onLog: execution.onLog,
          logBytes: SCRIPT_LIMITS.logBytes,
          deadline,
        }).pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
          Effect.provideService(Redactor, redactor),
          Effect.mapError(spawnFailed),
        )
        yield* Effect.annotateCurrentSpan(
          end._tag === "TimedOut"
            ? { "process.timedOut": end.reached }
            : end._tag === "Signaled"
              ? { "process.signal": end.signal }
              : { "process.exitCode": end.code },
        )
        if (end._tag === "TimedOut") {
          const message =
            end.reached === "ceiling"
              ? ScriptMessages.text("end.pastCeiling", { seconds: ceiling })
              : ScriptMessages.text("end.timedOut", { seconds })
          return yield* failed(message, {
            code: null,
            signal: "SIGTERM",
          })
        }
        const exit =
          end._tag === "Signaled"
            ? { code: null, signal: end.signal }
            : { code: end.code, signal: null }

        const size = yield* fs.stat(files.answer).pipe(
          Effect.map((info) => Number(info.size)),
          Effect.orElseSucceed(() => 0),
        )
        // The envelope `{"ok":true,"value":…}` is not counted.
        if (size > SCRIPT_LIMITS.resultBytes + 32) {
          return yield* failed(
            ScriptMessages.text("end.resultTooLarge", { bytes: SCRIPT_LIMITS.resultBytes }),
            exit,
          )
        }
        const answered = harnessAnswerOf(
          yield* fs.readFileString(files.answer).pipe(Effect.orElseSucceed(() => "")),
        )
        if (answered._tag === "Threw") {
          const reason = yield* redactor.scrub(answered.message)
          return yield* failed(ScriptMessages.text("end.threw", { reason }), exit)
        }
        if (answered._tag !== "Answered") {
          if (end._tag === "Signaled") {
            return yield* failed(ScriptMessages.text("end.killed", { signal: end.signal }), exit)
          }
          if (end.code !== 0) {
            return yield* failed(ScriptMessages.text("end.exited", { code: end.code }), exit)
          }
          return yield* failed(
            answered._tag === "None"
              ? ScriptMessages.text("end.noResult")
              : ScriptMessages.text("end.resultUnreadable"),
            exit,
          )
        }
        const returned = (yield* scrubbed(answered.value)) as Value
        const parsed = outputsOfReturned(returned, execution.file.outputs)
        if (parsed._tag === "Invalid") return yield* failed(issueText(parsed.issue), exit)
        const result: ScriptResult = {
          outputs: parsed.values,
          unparsed: parsed.unparsed,
          ...(answered.none ? {} : { returned }),
        }
        return result
      }, Effect.scoped)

      return ScriptRunner.of({ execute })
    }),
  )
}
