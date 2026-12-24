import {
  isListType,
  type LabelledRef,
  OUTPUT_LIMITS,
  type OutputSpec,
  outputsSize,
  type ProjectVariable,
  readTargets,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { Catalog, RunFailed, type RunScope, Workspaces } from "@daive/sdk/server"
import { Effect } from "effect"
import { ScriptMessages } from "../../messages.ts"
import type { FileFingerprint } from "../../shared/folderDigest.ts"
import type { ScriptFile } from "../../shared/script.ts"
import { EditorFiles } from "./EditorFiles.ts"
import { type ScriptCall, ScriptRunner } from "./ScriptRunner.ts"

/** The most of what a script returned beside its outputs that its log keeps, in characters. */
const RETURNED_LOGGED = 16_384

const failed = (message: Text) => new RunFailed({ message })

/** What a script returned that is not one of its `outputs`, as one line of its log; `null`: none. */
export const returnedLine = (
  returned: Value | undefined,
  outputs: ReadonlyArray<OutputSpec>,
): string | null => {
  if (returned === undefined || returned === null) return null
  const declared = new Set(outputs.map((one) => one.name))
  const rest =
    typeof returned === "object" && !Array.isArray(returned)
      ? Object.fromEntries(Object.entries(returned).filter(([name]) => !declared.has(name)))
      : returned
  if (typeof rest === "object" && !Array.isArray(rest) && Object.keys(rest).length === 0) {
    return null
  }
  const text = JSON.stringify(rest)
  return `returned ${text.length > RETURNED_LOGGED ? `${text.slice(0, RETURNED_LOGGED)}…` : text}`
}

/** What is executed once a guard let it start: the files it read, what it is given, its calls. */
export interface Judged {
  readonly name: string
  readonly file: Pick<ScriptFile, "outputs" | "isolated">
  readonly folder: string
  readonly fingerprints: ReadonlyArray<FileFingerprint>
  /** The variables its code imports, as judged: the run keeps these values to its end. */
  readonly variables: ReadonlyArray<ProjectVariable>
  readonly packagesFrom?: string
  readonly inputs: Readonly<Record<string, Value>>
  readonly target: LabelledRef | null
  /** In seconds. */
  readonly timeout: number
  readonly call: ScriptCall
}

/**
 * Executes the program of a folder in the run of a scope, and gives its declared outputs, checked,
 * each target it named by a text found. It guards nothing: a script's run is admitted by the kind
 * (`scriptKind.ts`), a step's code by `StepCode`, the two that call it.
 */
export const makeExecution = Effect.gen(function* () {
  const editorFiles = yield* EditorFiles
  const runner = yield* ScriptRunner
  const catalog = yield* Catalog
  const workspaces = yield* Workspaces

  /** What the script gave, each target it named by a text as one the catalog knows. */
  const resolveTargets = (
    outputs: ReadonlyArray<OutputSpec>,
    given: Readonly<Record<string, Value>>,
    unparsed: Readonly<Record<string, string>>,
  ) =>
    Effect.gen(function* () {
      const resolved: Record<string, Value> = {}
      for (const [name, value] of Object.entries(given)) {
        const spec = outputs.find((one) => one.name === name)
        if (spec === undefined) {
          resolved[name] = value
          continue
        }
        const read = yield* readTargets(spec.type, value, catalog.parse)
        const [unknown] = read.unknown
        if (unknown !== undefined) {
          return yield* failed(
            ScriptMessages.text("output.unparsed", { name: `${name}.${unknown.at}` }),
          )
        }
        resolved[name] = read.value
      }
      for (const [name, text] of Object.entries(unparsed)) {
        const spec = outputs.find((one) => one.name === name)
        const one = spec === undefined ? null : isListType(spec.type) ? spec.type.list : spec.type
        const kind =
          typeof one === "object" && one !== null && "target" in one ? one.target : undefined
        const refs: ReadonlyArray<LabelledRef> = (yield* catalog.parse(text, kind)).map(
          (summary) => ({
            kind: summary.ref.kind,
            id: summary.ref.id,
            label: summary.label,
          }),
        )
        const [first] = refs
        if (first === undefined) {
          return yield* failed(ScriptMessages.text("output.unparsed", { name }))
        }
        resolved[name] = spec !== undefined && isListType(spec.type) ? [...refs] : first
      }
      return resolved
    })

  return (scope: RunScope, judged: Judged) =>
    Effect.gen(function* () {
      const run = scope.run
      const workspaceDir =
        run.placement.workspace === null
          ? null
          : yield* workspaces.get(run.placement.workspace).pipe(
              Effect.map((workspace) => workspace.path),
              Effect.orElseSucceed(() => scope.cwd),
            )
      const result = yield* runner
        .execute({
          name: judged.name,
          file: judged.file,
          folder: judged.folder,
          files: judged.fingerprints,
          ...(judged.packagesFrom === undefined ? {} : { packagesFrom: judged.packagesFrom }),
          cwd: scope.cwd,
          place: { runId: run.id, workspaceDir, checkoutDir: scope.cwd },
          inputs: judged.inputs,
          target: judged.target,
          modules: yield* editorFiles.modules,
          variables: judged.variables,
          dryRun: run.grant.shadow,
          pageRun: run.request.reading,
          call: judged.call,
          onLog: scope.log,
          timeout: judged.timeout,
        })
        .pipe(Effect.mapError((ended) => failed(ended.message)))

      const outputs = yield* resolveTargets(judged.file.outputs, result.outputs, result.unparsed)
      // Said here with a sentence: past its limit the core takes an output for a bug of the kind.
      if (outputsSize(outputs) > OUTPUT_LIMITS.json) {
        return yield* failed(ScriptMessages.text("output.tooLarge", { bytes: OUTPUT_LIMITS.json }))
      }
      const rest = returnedLine(result.returned, judged.file.outputs)
      if (rest !== null) yield* scope.log(rest)
      return outputs
    })
})
