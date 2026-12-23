import type { LabelledRef, ProjectVariable, Text } from "@daive/sdk/contracts"
import { type ActionKind, Catalog, RunFailed, type RunScope, Runs } from "@daive/sdk/server"
import { Effect, Path, Stream } from "effect"
import { ScriptMessages } from "../../messages.ts"
import type { FileFingerprint } from "../../shared/folderDigest.ts"
import { declaredWritesOf } from "../../shared/rpcs.ts"
import {
  actionDefOfScript,
  SCRIPT_KIND,
  SCRIPT_LIMITS,
  type ScriptFile,
  secretsOf,
  secretUseOf,
  timeoutOf,
  writesOf,
} from "../../shared/script.ts"
import { admissionOf, startedByTool, startPreview } from "../domain/approvals.ts"
import { chainProblem } from "../domain/calls.ts"
import { scriptEditorRoute } from "../domain/routes.ts"
import { testIdOf } from "../domain/tests.ts"
import { Approvals } from "./Approvals.ts"
import { ancestorsOf } from "./ancestors.ts"
import { checkedScripts, functionsNow, withWritesIssues } from "./declaredWrites.ts"
import { type Judged, makeExecution } from "./execution.ts"
import { digestOfFingerprints } from "./folderFiles.ts"
import { ScriptCalls } from "./ScriptCalls.ts"
import { Scripts } from "./Scripts.ts"
import { ScriptTests } from "./ScriptTests.ts"
import { isScriptApproved, variablesFor } from "./variables.ts"

const failed = (message: Text) => new RunFailed({ message })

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
  const executed = yield* makeExecution
  const calls = yield* ScriptCalls
  const approvals = yield* Approvals
  const catalog = yield* Catalog
  const runs = yield* Runs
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
      // Read once, with the folder: what the card shows and the guard judges is what the run gets.
      const variables = yield* variablesFor(catalog, script.variables)
      return { script, fingerprints, variables, declared: declaredWritesOf(script.file, functions) }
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
      const byTool = startedByTool([scope.run, ...chain.runs])
      while (true) {
        const now = yield* read(name)
        const writes = writesOf(now.script.file)
        const folderApproved = yield* approvals.isApproved(name, now.fingerprints)
        const changedVariables = now.variables.filter((one) => !one.approved)
        const admission = admissionOf({
          behind: scope.behind,
          gesture: scope.run.grant.gesture,
          byTool,
          approved: folderApproved && changedVariables.length === 0,
          writes: writes.length > 0,
        })
        if (admission._tag === "start") {
          // A dry run approves nothing: what my launch would record, it leaves for a real one.
          if (admission.record && !folderApproved && !scope.run.grant.shadow) {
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
            variables: changedVariables,
            editor: scriptEditorRoute(name),
            writes: now.declared,
            secrets: secretsOf(now.script.file),
            launchedBy: (chain.runs.at(-1) ?? scope.run).launchedBy,
          }),
          allow: ScriptMessages.text("guard.run"),
          deny: ScriptMessages.text("guard.skip"),
        })
        if (answer === "deny") {
          return yield* failed(
            ScriptMessages.text(
              folderApproved
                ? "guard.variablesRefused"
                : change.unseen
                  ? "guard.unseenRefused"
                  : "guard.changedRefused",
            ),
          )
        }
        // My yes is to the folder and the variables the card read: one that changed since is asked
        // again. In a dry run it lets the code start and approves nothing; it never approves a
        // variable, which this run alone may use as the card showed it.
        const after = yield* read(name)
        if (
          sameFolder(after.fingerprints, now.fingerprints) &&
          sameVariables(after.variables, now.variables)
        ) {
          if (!folderApproved && !scope.run.grant.shadow) {
            yield* approvals
              .approve(name, now.fingerprints)
              .pipe(Effect.mapError((refused) => failed(refused.message)))
          }
          return { ...now, writes: scope.run.grant.shadow ? [] : writes }
        }
      }
    })

  /** One execution of a script's folder, as judged, and the outputs its run then gives. */
  const execute = (
    scope: RunScope,
    judged: Omit<Judged, "inputs" | "target" | "timeout"> & {
      readonly file: ScriptFile
      /** The made-up target of a test. */
      readonly target?: LabelledRef | null
    },
  ) =>
    Effect.gen(function* () {
      const outputs = yield* executed(scope, {
        ...judged,
        inputs: Object.fromEntries(scope.inputs.map((input) => [input.name, input.value])),
        target: Object.values(scope.run.targets).flat()[0] ?? judged.target ?? null,
        timeout: timeoutOf(judged.file),
      })
      for (const [name, value] of Object.entries(outputs)) yield* scope.output(name, value)
    })

  const startScript = (scope: RunScope) =>
    Effect.gen(function* () {
      // As judged: the only files the script's process loads, the only writes that do not ask.
      const { script, fingerprints, variables, writes } = yield* admitted(scope)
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
        variables,
        call: yield* calls.open(scope, {
          script: script.name,
          writes,
          secrets: secretUseOf(script.name, script.file, digestOfFingerprints(fingerprints)),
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
        target: test.target,
        folder: test.folder,
        fingerprints: test.fingerprints,
        variables: yield* variablesFor(catalog, test.variables),
        packagesFrom: path.join(scripts.folder, owner),
        call: yield* calls.open(scope, {
          script: owner,
          writes: [],
          secrets: secretUseOf(owner, test.file, digestOfFingerprints(test.fingerprints)),
          trial: true,
          example: test.target,
          state: "copy",
        }),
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
          Effect.map(isScriptApproved(approvals, catalog, script), (approved) => {
            const def = actionDefOfScript(script)
            return approved ? def : { ...def, waitsAlone: ScriptMessages.text("guard.waitsAlone") }
          }),
        ),
      ),
    ),
    unlisted: tests.unlisted,
    // Its writes through Daive go by the core's doors, which hold them; its own code is not held.
    dryRuns: true,
    withoutWorkspace: true,
    dryRunNotice: {
      before: ScriptMessages.text("dryRun.before"),
      after: ScriptMessages.text("dryRun.after"),
    },
    // Its folder and its variables as they are now, against my approval: what Claude's card warns of. A folder that
    // cannot be read says nothing here; its run says why.
    unapproved: (name) =>
      scripts.reading(name).pipe(
        Effect.flatMap(({ script }) => isScriptApproved(approvals, catalog, script)),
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

/** Whether two readings of the variables a script uses gave the same types and values. */
const sameVariables = (
  a: ReadonlyArray<ProjectVariable>,
  b: ReadonlyArray<ProjectVariable>,
): boolean => a.length === b.length && a.every((one, index) => one.digest === b[index]?.digest)

/** Registers the `script` kind for as long as the plugin is loaded. */
export const registerScriptKind = Effect.gen(function* () {
  const catalog = yield* Catalog
  const kind = yield* makeScriptKind
  yield* catalog.registerActionKind(kind)
})
