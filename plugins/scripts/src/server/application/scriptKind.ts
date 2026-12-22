import {
  isListType,
  type LabelledRef,
  OUTPUT_LIMITS,
  type OutputSpec,
  outputsSize,
  readTargets,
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
import { Effect, Path, Stream } from "effect"
import { ScriptMessages } from "../../messages.ts"
import type { FileFingerprint } from "../../shared/folderDigest.ts"
import { declaredWritesOf } from "../../shared/rpcs.ts"
import {
  actionDefOfScript,
  SCRIPT_KIND,
  SCRIPT_LIMITS,
  type ScriptFile,
  timeoutOf,
  writesOf,
} from "../../shared/script.ts"
import { admissionOf, startPreview } from "../domain/approvals.ts"
import { chainProblem } from "../domain/calls.ts"
import { scriptEditorRoute } from "../domain/routes.ts"
import { testIdOf } from "../domain/tests.ts"
import { Approvals } from "./Approvals.ts"
import { ancestorsOf } from "./ancestors.ts"
import { checkedScripts, functionsNow, withWritesIssues } from "./declaredWrites.ts"
import { EditorFiles } from "./EditorFiles.ts"
import { digestOfFingerprints } from "./folderFiles.ts"
import { ScriptCalls } from "./ScriptCalls.ts"
import { type ScriptCall, ScriptRunner } from "./ScriptRunner.ts"
import { Scripts } from "./Scripts.ts"
import { ScriptTests } from "./ScriptTests.ts"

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
 * Who may start the process, and which of its writes leave without asking me, is decided here,
 * first, before anything is spawned: from who is behind the run as the core judged it
 * (`RunScope.behind`) and from whether the folder is as I approved it on this machine
 * (`admissionOf`, the table). A folder that has to be asked about waits on a confirm card that
 * names who started it, the files that changed and the writes it declares: yes approves the folder
 * as the card read it and starts, no ends the run. A folder that changed again while the card
 * waited is asked again: what I approve is what runs. While Claude is in a turn in the folder,
 * neither my launch nor my yes approves it (`Approvals.approve`): the run ends, saying why.
 *
 * Everything comes from the one reading that was judged (`Scripts.reading`): the files the process
 * may load, and the writes it may make. A `script.json` that changes later gives the run nothing.
 *
 * A dry run of a script (`Grant.shadow`) is the one my launch of it does not leave a trace of: its
 * state is a copy forgotten at its end, my launch approves nothing (no folder is approved by an
 * essay), and what it writes through Daive is held by the core's doors. Its own code is not held:
 * a command, a file or a network call it makes is real, which `dryRunNotice` says before the
 * launch and on the run's page, and `dryRun` of `daive:core` lets it hold itself back.
 *
 * A script with issues does not start; a script does not launch itself, not even through another
 * script (a run of it among the run's parents), and scripts launch one
 * another `SCRIPT_LIMITS.maxDepth` deep at most. What the script then does toward the outside is
 * the core's to guard (`ScriptCalls`). A run of a script has no `reattach` nor `resume`: after a
 * restart it is `interrupted`, and one I start again is judged again.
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
  const tests = yield* ScriptTests
  const path = yield* Path.Path

  /** The script as its folder is now, in one reading, checked against the functions of now. */
  const read = (name: string) =>
    Effect.gen(function* () {
      const { script, fingerprints } = yield* scripts
        .reading(name)
        .pipe(Effect.mapError((refused) => failed(refused.message)))
      const functions = yield* functionsNow(catalog)
      const checked = withWritesIssues(script, functions)
      if (checked.issues.length > 0) return yield* failed(ScriptMessages.text("end.hasIssues"))
      return { script, fingerprints, declared: declaredWritesOf(script.file, functions) }
    })

  /** The script of the run of `scope`, once it may start; fails the run otherwise. */
  const admitted = (scope: RunScope) =>
    Effect.gen(function* () {
      const name = scope.run.subject.name
      const chain = yield* ancestorsOf(runs, scope.run)
      const problem = chain.complete
        ? chainProblem(
            name,
            chain.runs.map((run) => run.subject),
          )
        : "tooDeep"
      if (problem === "itself") return yield* failed(ScriptMessages.text("guard.launchesItself"))
      if (problem === "tooDeep") {
        return yield* failed(
          ScriptMessages.text("guard.tooDeep", { depth: SCRIPT_LIMITS.maxDepth }),
        )
      }
      const byTool = [scope.run, ...chain.runs].some(
        ({ launchedBy }) => launchedBy._tag === "Session" && launchedBy.tool !== undefined,
      )
      while (true) {
        const now = yield* read(name)
        const writes = writesOf(now.script.file)
        const admission = admissionOf({
          behind: scope.behind,
          gesture: scope.run.grant.gesture,
          byTool,
          approved: yield* approvals.isApproved(name, now.fingerprints),
          writes: writes.length > 0,
        })
        if (admission._tag === "start") {
          // A dry run approves nothing: what my launch would record, it leaves for a real one.
          if (admission.record && !scope.run.grant.shadow) {
            yield* approvals
              .approve(name, now.fingerprints)
              .pipe(Effect.mapError((refused) => failed(refused.message)))
          }
          return { ...now, writes: admission.writes && !scope.run.grant.shadow ? writes : [] }
        }
        const change = yield* approvals.changeOf(name, now.fingerprints)
        const answer = yield* scope.confirm({
          preview: startPreview({
            name,
            change,
            editor: scriptEditorRoute(name),
            writes: now.declared,
            launchedBy: (chain.runs.at(-1) ?? scope.run).launchedBy,
          }),
          allow: ScriptMessages.text("guard.run"),
          deny: ScriptMessages.text("guard.skip"),
        })
        if (answer === "deny") {
          return yield* failed(
            ScriptMessages.text(change.unseen ? "guard.unseenRefused" : "guard.changedRefused"),
          )
        }
        // My yes is to the folder the card read: one that changed since is asked again. In a dry
        // run it lets the code start and approves nothing.
        const after = yield* read(name)
        if (sameFolder(after.fingerprints, now.fingerprints)) {
          if (!scope.run.grant.shadow) {
            yield* approvals
              .approve(name, now.fingerprints)
              .pipe(Effect.mapError((refused) => failed(refused.message)))
          }
          return { ...now, writes: scope.run.grant.shadow ? [] : writes }
        }
      }
    })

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

  /** One execution of a script's folder, as judged, and the outputs its run then gives. */
  const execute = (
    scope: RunScope,
    judged: {
      readonly name: string
      readonly file: ScriptFile
      readonly folder: string
      readonly fingerprints: ReadonlyArray<FileFingerprint>
      readonly packagesFrom?: string
      readonly call: ScriptCall
    },
  ) =>
    Effect.gen(function* () {
      const run = scope.run
      const workspaceDir = yield* workspaces.get(run.placement.workspace).pipe(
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
          inputs: Object.fromEntries(scope.inputs.map((input) => [input.name, input.value])),
          target: Object.values(run.targets).flat()[0] ?? null,
          modules: yield* editorFiles.modules,
          dryRun: run.grant.shadow,
          call: judged.call,
          onLog: scope.log,
          timeout: timeoutOf(judged.file),
        })
        .pipe(Effect.mapError((ended) => failed(ended.message)))

      const outputs = yield* resolveTargets(judged.file.outputs, result.outputs, result.unparsed)
      // Said here with a sentence: past its limit the core takes an output for a bug of the kind.
      if (outputsSize(outputs) > OUTPUT_LIMITS.json) {
        return yield* failed(ScriptMessages.text("output.tooLarge", { bytes: OUTPUT_LIMITS.json }))
      }
      const rest = returnedLine(result.returned, judged.file.outputs)
      if (rest !== null) yield* scope.log(rest)
      for (const [name, value] of Object.entries(outputs)) yield* scope.output(name, value)
    })

  const startScript = (scope: RunScope) =>
    Effect.gen(function* () {
      // As judged: the only files the script's process loads, the only writes that do not ask.
      const { script, fingerprints, writes } = yield* admitted(scope)
      // A dry run is admitted with no write approved beforehand (the core's doors hold them all
      // anyway), and keeps the script's state in a copy of its own, as a test does.
      const dry = scope.run.grant.shadow
      const folder = yield* scripts
        .folderOf(script.name)
        .pipe(Effect.mapError((refused) => failed(refused.message)))
      yield* execute(scope, {
        name: script.name,
        file: script.file,
        folder,
        fingerprints,
        call: yield* calls.open(scope, {
          script: script.name,
          writes,
          state: dry ? "copy" : "own",
        }),
      })
    })

  /**
   * A test (`ScriptTests`): its copy as it was made, run as the script would be, from the script's
   * place in the project for its packages. I alone launch it (the core refuses any other launch of
   * an unlisted action; said again here, where the process starts). It approves nothing and is
   * approved by nothing: every write it makes asks me, declared or not, and it keeps the script's
   * state in a copy of its own, which it reads as the script's is and never writes back.
   */
  const startTest = (scope: RunScope) =>
    Effect.gen(function* () {
      if (scope.behind !== "me") return yield* failed(ScriptMessages.text("guard.testByMe"))
      const test = yield* tests.get(scope.run.subject.name)
      if (test === null) return yield* failed(ScriptMessages.text("test.gone"))
      const owner = test.script ?? test.name
      yield* execute(scope, {
        name: test.name,
        file: test.file,
        folder: test.folder,
        fingerprints: test.fingerprints,
        packagesFrom: path.join(scripts.folder, owner),
        call: yield* calls.open(scope, { script: owner, writes: [], state: "copy" }),
      })
    })

  const start = (scope: RunScope) =>
    testIdOf(scope.run.subject.name) === null ? startScript(scope) : startTest(scope)

  const kind: ActionKind = {
    kind: SCRIPT_KIND,
    label: ScriptMessages.text("kind"),
    plural: ScriptMessages.text("kindPlural"),
    editorOf: (def) =>
      testIdOf(def.name) === null ? scriptEditorRoute(def.name) : tests.editorOf(def.name),
    // Following the approvals too: a script's folder approved, or changed, says it at once.
    definitions: checkedScripts(scripts, catalog, approvals.changes).pipe(
      Stream.mapEffect((all) =>
        Effect.forEach(all, (script) =>
          Effect.map(approvals.isApprovedAs(script.name, script.digest), (approved) => {
            const def = actionDefOfScript(script)
            return approved ? def : { ...def, waitsAlone: ScriptMessages.text("guard.waitsAlone") }
          }),
        ),
      ),
    ),
    unlisted: tests.unlisted,
    // Its writes through Daive go by the core's doors, which hold them; its own code is not held.
    dryRuns: true,
    dryRunNotice: {
      before: ScriptMessages.text("dryRun.before"),
      after: ScriptMessages.text("dryRun.after"),
    },
    // Its folder as it is now, against my approval: what Claude's card warns of. A folder that
    // cannot be read says nothing here; its run says why.
    unapproved: (name) =>
      scripts.reading(name).pipe(
        Effect.flatMap(({ fingerprints }) => approvals.isApproved(name, fingerprints)),
        Effect.map((approved) => !approved),
        Effect.orElseSucceed(() => false),
      ),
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
