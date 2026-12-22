import { MyScripts } from "@daive/plugin-scripts/server"
import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  type ActionDef,
  fingerprint,
  isEnded,
  issueOf,
  literal,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { type ActionKind, Catalog, RunFailed, type RunScope } from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import { TemplatesMessages } from "../../messages.ts"
import { dataIssues, scriptInputs } from "../../shared/issues.ts"
import {
  formErrorText,
  isForm,
  TEMPLATE_KIND,
  type TemplateFile,
  type TemplateInfo,
  titleOf,
  type Values,
} from "../../shared/template.ts"
import { templateRoute } from "../domain/routes.ts"
import { Forms } from "./Forms.ts"
import { bytesOf, DATA_BYTES, renderOfRun, Shown } from "./Shown.ts"
import { Templates } from "./Templates.ts"

/** The run's wait while I have not answered. */
export const FORM_WAIT = "form"

/** The step of the run that reads its data: one script, once. */
const DATA_STEP = "data"

const failed = (message: Text) => new RunFailed({ message })

const defOf = (one: TemplateInfo, scripts: ReadonlyArray<MyScript>): ReadonlyArray<ActionDef> => {
  const { file } = one
  if (file === null) return []
  const issues = [...one.issues, ...dataIssues(file, scripts)]
  return [
    {
      name: one.name,
      label: titleOf(one.name, file),
      description: literal(file.description),
      inputs: file.inputs,
      outputs: file.outputs ?? [],
      bindings: [],
      effects: "read",
      issues:
        issues.length === 0 && one.state === "problems"
          ? [issueOf(TemplatesMessages.text("issue.notCompiled"))]
          : issues,
      digest: fingerprint([one.digest, JSON.parse(JSON.stringify(file)) as Value]),
    },
  ]
}

/**
 * The `template` kind of action: a run shows one of my templates and waits for me, on its card. A
 * form ends with the outputs it declares (`onSuccess`), or fails with the error it gives
 * (`onError`); a page ends once I read it. So a workflow shows either as any action. The view is
 * what it was as the run began: its inputs, its data (its script is a step of the run) and its code
 * are kept with it (`Shown`), and a restart shows the same again. Nothing leaves: a form writes
 * nothing by itself.
 */
export const makeTemplateKind = Effect.gen(function* () {
  const templates = yield* Templates
  const shown = yield* Shown
  const scripts = yield* MyScripts
  const forms = yield* Forms

  /** What the script of `file` gives now, run as a step of this run. */
  const dataOf = (scope: RunScope, file: TemplateFile, inputs: Values) =>
    Effect.gen(function* () {
      if (file.data === undefined) return { data: {} as Values, run: null }
      const name = file.data.script
      const wrong = failed(TemplatesMessages.text("run.dataFailed", { script: name }))
      const script = (yield* scripts.list).find((one) => one.name === name)
      if (script === undefined) return yield* wrong
      const trusts = new Map(scope.inputs.map((one) => [one.name, one.trust]))
      const trust = [...trusts.values()].some((one) => one !== "own") ? "outside" : "own"
      const child = yield* scope.children
        .launch({
          subject: { kind: "script", name },
          targets: [],
          inputs: Object.fromEntries(
            Object.entries(scriptInputs(file, script, inputs)).map(([to, value]) => [
              to,
              { value, trust },
            ]),
          ),
          place: "parent",
          step: DATA_STEP,
          once: true,
        })
        .pipe(Effect.mapError((refused) => failed(refused.message)))
      const ended = yield* scope.children.follow(child.id).pipe(
        Stream.takeUntil((run) => isEnded(run.status) || run.status === "interrupted"),
        Stream.runLast,
        Effect.map(Option.getOrNull),
      )
      if (ended?.status !== "succeeded") {
        return yield* ended?.error == null ? wrong : failed(ended.error)
      }
      if (ended.readOutside) yield* scope.markOutside
      return { data: ended.outputs as Values, run: ended.id }
    })

  /** What the run shows, kept as it begins; found again after a restart. */
  const viewOf = (scope: RunScope) =>
    Effect.gen(function* () {
      const id = renderOfRun(scope.run.id)
      const kept = yield* Effect.option(shown.render(id))
      if (Option.isSome(kept)) return kept.value
      const name = scope.run.subject.name
      const { file, issues } = yield* templates
        .read(name)
        .pipe(Effect.mapError((refused) => failed(refused.message)))
      if (file === null || issues.length > 0) {
        return yield* failed(TemplatesMessages.text("refused.issues"))
      }
      // The view holds what others wrote: what it gives back may be theirs.
      if (scope.inputs.some((one) => one.trust !== "own")) yield* scope.markOutside
      const inputs = Object.fromEntries(scope.inputs.map((one) => [one.name, one.value]))
      const { data, run } = yield* dataOf(scope, file, inputs)
      if (bytesOf(data) > DATA_BYTES) {
        return yield* failed(TemplatesMessages.text("run.dataTooLarge"))
      }
      if ((yield* shown.current)[name] === undefined) {
        const made = yield* templates
          .compile(name)
          .pipe(Effect.mapError((refused) => failed(refused.message)))
        if (made._tag === "Failed") {
          const reason = made.problems[0]?.message ?? ""
          return yield* failed(TemplatesMessages.text("run.notCompiled", { reason }))
        }
      }
      const compiled = (yield* shown.current)[name]
      if (compiled === undefined) {
        return yield* failed(TemplatesMessages.text("refused.unknown", { name }))
      }
      yield* shown.keepRender(
        {
          template: name,
          title: file.label.trim() || name,
          inputs,
          data,
          run,
          compiled,
          ...(isForm(file) ? { outputs: file.outputs ?? [] } : {}),
        },
        id,
      )
      return yield* shown.render(id).pipe(Effect.mapError((refused) => failed(refused.message)))
    })

  const show = (scope: RunScope) =>
    Effect.gen(function* () {
      const view = yield* viewOf(scope)
      const { title } = view
      const announced = scope.wait({
        id: FORM_WAIT,
        forMe: true,
        reason: TemplatesMessages.text(view.outputs === undefined ? "form.read" : "form.fill", {
          title,
        }),
      })
      const answer = yield* forms.wait(scope.run.id, view.outputs ?? [], announced)
      yield* scope.unwait(FORM_WAIT)
      // As its author wrote it: a workflow's next steps read it (`{{ step.error }}`).
      if (answer._tag === "Error") return yield* failed(literal(formErrorText(answer.error)))
      for (const [name, value] of Object.entries(answer.outputs)) yield* scope.output(name, value)
    })

  const kind: ActionKind = {
    kind: TEMPLATE_KIND,
    label: TemplatesMessages.text("kind"),
    plural: TemplatesMessages.text("kindPlural"),
    // It writes nothing, and its script is a dry run of its own.
    dryRuns: true,
    definitions: Stream.zipLatest(templates.changes, scripts.changes).pipe(
      Stream.map(([all, mine]) => all.flatMap((one) => defOf(one, mine))),
    ),
    editorOf: (def) => templateRoute(def.name),
    start: show,
    reattach: show,
    resume: show,
    forget: (run) => shown.dropRender(renderOfRun(run)),
  }
  return kind
})

/** Registers the `template` kind for as long as the plugin is loaded. */
export const registerTemplateKind = Effect.gen(function* () {
  const catalog = yield* Catalog
  yield* catalog.registerActionKind(yield* makeTemplateKind)
})
