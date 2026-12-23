import {
  type LabelledRef,
  type OutputSpec,
  type ProjectVariable,
  type Value,
  variableImportsOf,
} from "@daive/sdk/contracts"
import { RunFailed, type RunScope, Runs } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path } from "effect"
import { ScriptMessages } from "../../messages.ts"
import { fingerprintsOfTexts } from "../../shared/folderDigest.ts"
import { SCRIPT_LIMITS, SCRIPT_PROGRAM } from "../../shared/script.ts"
import { admissionOf, startedByTool, stepPreview } from "../domain/approvals.ts"
import { Approvals } from "./Approvals.ts"
import { ancestorsOf } from "./ancestors.ts"
import { makeExecution } from "./execution.ts"
import { sha256 } from "./folderFiles.ts"
import { ScriptCalls } from "./ScriptCalls.ts"
import { Scripts } from "./Scripts.ts"
import { variablesAmong } from "./variables.ts"

/** The code of one step of a run, and what it is given. */
export interface StepCodeRun {
  /**
   * What my approval of it is kept under, the same from one run to the next: whose it is and the
   * step (`launch-review-app/parse`). `null`: a draft's, which nothing approves.
   */
  readonly approvedAs: string | null
  /** Its name in the run, its own there: what it launches are steps of it (`parse#1`). */
  readonly step: string
  /** What the cards, the notices and the log call it. */
  readonly title: string
  /** A whole program, as a script's `script.ts`: its default export takes `(input, daive)`. */
  readonly code: string
  readonly inputs: Readonly<Record<string, Value>>
  readonly outputs: ReadonlyArray<OutputSpec>
  readonly target: LabelledRef | null
  /** The variables of the project the run keeps: its code imports from these alone. */
  readonly variables: ReadonlyArray<ProjectVariable>
  /** In seconds; a script's own default without it. */
  readonly timeout?: number
  /** Run once it is admitted, just before its process starts. */
  readonly starting: Effect.Effect<void>
}

/** No script has such a name: an approval of a step never passes for one of a script. */
const approvalName = (approvedAs: string) => `step:${approvedAs}`

/**
 * The code of a step, for a plugin whose runs hold some (a workflow): run as a script's program
 * is, in a process of its own, in the plugin's run, without being a script: no folder, no action,
 * no entry in my list. It is guarded as a script is (`admissionOf`): my own launch runs it, and
 * approves it as it is; with nobody watching, or when Claude launched the run, code that is not as
 * I approved it on this machine waits on a card that shows it whole. It declares no write: each
 * one it makes through Daive asks me. In a dry run, and in a draft, nothing is approved.
 */
export class StepCode extends Context.Service<
  StepCode,
  {
    /** Runs `code` in the run of `scope`: its declared outputs, checked. */
    readonly run: (
      scope: RunScope,
      code: StepCodeRun,
    ) => Effect.Effect<Readonly<Record<string, Value>>, RunFailed>
  }
>()("@daive/plugin-scripts/StepCode") {
  static readonly layer = Layer.effect(
    StepCode,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const scripts = yield* Scripts
      const approvals = yield* Approvals
      const calls = yield* ScriptCalls
      const runs = yield* Runs
      const executed = yield* makeExecution

      return StepCode.of({
        run: Effect.fn("scripts.StepCode.run")(function* (scope: RunScope, code: StepCodeRun) {
          const files = { [SCRIPT_PROGRAM]: code.code }
          const fingerprints = fingerprintsOfTexts(files, sha256)
          const name = approvalName(code.approvedAs ?? code.step)
          const keeps = code.approvedAs !== null && !scope.run.grant.shadow
          const approve = keeps
            ? approvals
                .approve(name, fingerprints)
                .pipe(Effect.mapError((refused) => new RunFailed({ message: refused.message })))
            : Effect.void

          const imports = variableImportsOf(code.code)
          if (imports.otherwise) {
            return yield* new RunFailed({ message: ScriptMessages.text("issue.variablesWhole") })
          }
          const variables = yield* variablesAmong(code.variables, imports.names)
          const changedVariables = variables.filter((one) => !one.approved)
          const codeApproved =
            code.approvedAs !== null && (yield* approvals.isApproved(name, fingerprints))

          const chain = yield* ancestorsOf(runs, scope.run)
          const admission = admissionOf({
            behind: scope.behind,
            gesture: scope.run.grant.gesture,
            byTool: startedByTool([scope.run, ...chain.runs]),
            approved: codeApproved && changedVariables.length === 0,
            writes: false,
          })
          if (admission._tag === "ask") {
            const change = yield* approvals.changeOf(name, fingerprints)
            const answer = yield* scope.confirm({
              preview: stepPreview({
                title: code.title,
                approved: codeApproved,
                variables: changedVariables,
                unseen: code.approvedAs === null || change.unseen,
                code: code.code,
                launchedBy: (chain.runs.at(-1) ?? scope.run).launchedBy,
              }),
              allow: ScriptMessages.text("guard.run"),
              deny: ScriptMessages.text("guard.skip"),
            })
            if (answer === "deny") {
              return yield* new RunFailed({
                message: ScriptMessages.text(
                  codeApproved ? "guard.variablesRefused" : "guard.stepRefused",
                ),
              })
            }
            // The card showed this very text, which is what runs below, with these very values: my
            // yes approves the text, and lets this run alone use the values.
            if (!codeApproved) yield* approve
          } else if (admission.record && !codeApproved) yield* approve

          const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-step-" }).pipe(
            Effect.tap((made) => fs.writeFileString(path.join(made, SCRIPT_PROGRAM), code.code)),
            Effect.mapError(
              (error) =>
                new RunFailed({
                  message: ScriptMessages.text("end.spawnFailed", { reason: error.message }),
                }),
            ),
          )
          yield* code.starting
          return yield* executed(scope, {
            name: code.title,
            file: { outputs: code.outputs },
            folder,
            fingerprints,
            variables,
            // The packages of the project, as a script finds them.
            packagesFrom: path.join(scripts.folder, code.step),
            inputs: code.inputs,
            target: code.target,
            timeout: Math.min(
              code.timeout ?? SCRIPT_LIMITS.defaultTimeoutSeconds,
              SCRIPT_LIMITS.maxTimeoutSeconds,
            ),
            call: yield* calls.open(scope, {
              script: name,
              title: code.title,
              step: code.step,
              writes: [],
              secrets: null,
              state: "empty",
            }),
          })
        }, Effect.scoped),
      })
    }),
  )
}
