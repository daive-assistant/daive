import {
  isListType,
  type LabelledRef,
  OUTPUT_LIMITS,
  type OutputSpec,
  outputsSize,
  type Subject,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import {
  type ActionKind,
  Catalog,
  RunFailed,
  type RunScope,
  Runs,
  Workspaces,
} from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import { ScriptMessages } from "../../messages.ts"
import {
  actionDefOfScript,
  SCRIPT_KIND,
  SCRIPT_LIMITS,
  type ScriptInfo,
  timeoutOf,
} from "../../shared/script.ts"
import { admissionOf, changedPreview } from "../domain/approvals.ts"
import { ANCESTORS_READ, chainProblem } from "../domain/calls.ts"
import type { FileFingerprint } from "../domain/scriptFolder.ts"
import { Approvals } from "./Approvals.ts"
import { EditorFiles } from "./EditorFiles.ts"
import { digestOfFingerprints } from "./folderFiles.ts"
import { ScriptCalls } from "./ScriptCalls.ts"
import { ScriptRunner } from "./ScriptRunner.ts"
import { Scripts } from "./Scripts.ts"

/** The plugin's id: its pages are under `/p/scripts`. */
export const PLUGIN_ID = "scripts"

/** The editor of the script `name` (the web's `editorRoute`): where a run and a card lead. */
export const scriptEditorRoute = (name: string): string =>
  `/p/${PLUGIN_ID}/s/${encodeURIComponent(name)}`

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

/**
 * The `script` kind of action: its definitions are the scripts' folders; a run executes the
 * script's program once, in the run's checkout, and what it returns gives the run its outputs.
 *
 * Who may start the process is decided here, first, from who is behind the run as the core judged
 * it (`RunScope.behind`), before anything is spawned:
 *
 * - nobody (a plugin's trigger, a plugin's rule alone, a step of either): never. The run fails.
 * - me (the dialog, a firing I released): it starts, and its folder is approved as it is. A step of
 *   my run starts too, and approves nothing: what a script launched is not my gesture.
 * - a rule that fired alone (or a step of its run): only when the folder is as I approved it on
 *   this machine. Otherwise the run waits on a confirm card that names the files that changed:
 *   yes approves the folder as the card read it and starts, no ends the run. A folder that
 *   changed again while the card waited is asked again: what I approve is what runs.
 *
 * A script with issues does not start; a script does not launch itself, and scripts launch one
 * another `SCRIPT_LIMITS.maxDepth` deep at most. What the script then does toward the outside is
 * the core's to guard (`ScriptCalls`). A run of a script has no `reattach` nor `resume`: after a
 * restart it is `interrupted`.
 */
export const makeScriptKind = Effect.gen(function* () {
  const scripts = yield* Scripts
  const editorFiles = yield* EditorFiles
  const runner = yield* ScriptRunner
  const calls = yield* ScriptCalls
  const approvals = yield* Approvals
  const catalog = yield* Catalog
  const runs = yield* Runs
  const workspaces = yield* Workspaces

  /** The subjects of the runs `scope` is a step of, the nearest first. */
  const ancestorsOf = (scope: RunScope) =>
    Effect.gen(function* () {
      const found: Array<Subject> = []
      let parent = scope.run.parent
      while (parent !== null && found.length < ANCESTORS_READ) {
        const run = yield* Effect.option(runs.get(parent))
        if (run._tag === "None") break
        found.push(run.value.subject)
        parent = run.value.parent
      }
      return { subjects: found, complete: parent === null }
    })

  /** The script as its folder is now, with each file's fingerprint: refused when it cannot run. */
  const read = (name: string) =>
    Effect.gen(function* () {
      const script = yield* scripts.get(name)
      const fingerprints = yield* scripts.fingerprints(name)
      return { script, fingerprints }
    }).pipe(Effect.mapError((refused) => failed(refused.message)))

  const runnable = (script: ScriptInfo) =>
    script.issues.length > 0
      ? Effect.fail(failed(ScriptMessages.text("end.hasIssues")))
      : Effect.void

  /**
   * The script a run alone may start: as I approved it, or as I said yes to on the card. Asked
   * again when its folder is no longer what the card read.
   */
  const approved = (scope: RunScope, name: string) =>
    Effect.gen(function* () {
      while (true) {
        const now = yield* read(name)
        yield* runnable(now.script)
        if (yield* approvals.isApproved(name, now.fingerprints)) return now
        const change = yield* approvals.changeOf(name, now.fingerprints)
        const answer = yield* scope.confirm({
          preview: changedPreview(name, change, scriptEditorRoute(name)),
          allow: ScriptMessages.text("guard.run"),
          deny: ScriptMessages.text("guard.skip"),
        })
        if (answer === "deny") {
          return yield* failed(
            ScriptMessages.text(change.unseen ? "guard.unseenRefused" : "guard.changedRefused"),
          )
        }
        // My yes is to the folder the card read: one that changed since is asked again.
        const after = yield* read(name)
        if (sameFolder(after.fingerprints, now.fingerprints)) {
          yield* approvals.approve(name, now.fingerprints)
        }
      }
    })

  /** The script of the run of `scope`, once it may start; fails the run otherwise. */
  const admitted = (scope: RunScope) =>
    Effect.gen(function* () {
      const name = scope.run.subject.name
      const admission = admissionOf(scope.behind, scope.run.parent !== null)
      // Nobody is behind it: nothing is read of the script, nothing is spawned.
      if (admission._tag === "refuse") {
        return yield* failed(ScriptMessages.text("guard.nobodyBehind"))
      }
      const chain = yield* ancestorsOf(scope)
      const problem = chain.complete ? chainProblem(name, chain.subjects) : "tooDeep"
      if (problem === "itself") return yield* failed(ScriptMessages.text("guard.launchesItself"))
      if (problem === "tooDeep") {
        return yield* failed(
          ScriptMessages.text("guard.tooDeep", { depth: SCRIPT_LIMITS.maxDepth }),
        )
      }
      if (admission._tag === "approved") return yield* approved(scope, name)
      const now = yield* read(name)
      yield* runnable(now.script)
      if (admission.record) yield* approvals.approve(name, now.fingerprints)
      return now
    })

  /** The `{ target }` outputs written as text, as targets the catalog knows. */
  const resolveTargets = (
    outputs: ReadonlyArray<OutputSpec>,
    unparsed: Readonly<Record<string, string>>,
  ) =>
    Effect.gen(function* () {
      const resolved: Record<string, Value> = {}
      for (const [name, text] of Object.entries(unparsed)) {
        const spec = outputs.find((one) => one.name === name)
        const refs: ReadonlyArray<LabelledRef> = (yield* catalog.parse(text)).map((summary) => ({
          kind: summary.ref.kind,
          id: summary.ref.id,
          label: summary.label,
        }))
        const [first] = refs
        if (first === undefined) {
          return yield* failed(ScriptMessages.text("output.unparsed", { name }))
        }
        resolved[name] = spec !== undefined && isListType(spec.type) ? [...refs] : first
      }
      return resolved
    })

  const start = (scope: RunScope) =>
    Effect.gen(function* () {
      const { script } = yield* admitted(scope)
      const run = scope.run
      const folder = yield* scripts
        .folderOf(script.name)
        .pipe(Effect.mapError((refused) => failed(refused.message)))
      const workspaceDir = yield* workspaces.get(run.placement.workspace).pipe(
        Effect.map((workspace) => workspace.path),
        Effect.orElseSucceed(() => scope.cwd),
      )
      const result = yield* runner
        .execute({
          name: script.name,
          file: script.file,
          folder,
          cwd: scope.cwd,
          place: { runId: run.id, workspaceDir, checkoutDir: scope.cwd },
          inputs: Object.fromEntries(scope.inputs.map((input) => [input.name, input.value])),
          target: Object.values(run.targets).flat()[0] ?? null,
          modules: yield* editorFiles.modules,
          call: yield* calls.open(scope, script.name),
          onLog: scope.log,
          timeout: timeoutOf(script.file),
        })
        .pipe(Effect.mapError((ended) => failed(ended.message)))

      const outputs: Readonly<Record<string, Value>> = {
        ...result.outputs,
        ...(yield* resolveTargets(script.file.outputs, result.unparsed)),
      }
      // Said here with a sentence: past its limit the core takes an output for a bug of the kind.
      if (outputsSize(outputs) > OUTPUT_LIMITS.json) {
        return yield* failed(ScriptMessages.text("output.tooLarge", { bytes: OUTPUT_LIMITS.json }))
      }
      const rest = returnedLine(result.returned, script.file.outputs)
      if (rest !== null) yield* scope.log(rest)
      for (const [name, value] of Object.entries(outputs)) yield* scope.output(name, value)
    })

  const kind: ActionKind = {
    kind: SCRIPT_KIND,
    label: ScriptMessages.text("kind"),
    plural: ScriptMessages.text("kindPlural"),
    editorOf: (def) => scriptEditorRoute(def.name),
    definitions: scripts.changes.pipe(Stream.map((all) => all.map(actionDefOfScript))),
    start,
  }
  return kind
})

/** Whether two readings of a folder are the same folder: every file, by path and content. */
const sameFolder = (
  a: ReadonlyArray<FileFingerprint>,
  b: ReadonlyArray<FileFingerprint>,
): boolean => digestOfFingerprints(a) === digestOfFingerprints(b)

/** Registers the `script` kind for as long as the plugin is loaded. */
export const registerScriptKind = Effect.gen(function* () {
  const catalog = yield* Catalog
  const kind = yield* makeScriptKind
  yield* catalog.registerActionKind(kind)
})
