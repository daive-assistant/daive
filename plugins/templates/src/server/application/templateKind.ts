import { MyScripts } from "@daive/plugin-scripts/server"
import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  type ActionDef,
  fingerprint,
  isEnded,
  issueOf,
  literal,
  type OutputSpec,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { type ActionKind, Catalog, RunFailed, type RunScope } from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import { TemplatesMessages } from "../../messages.ts"
import { dataIssues, scriptInputs } from "../../shared/issues.ts"
import { parseMarkdown, renderMarkdown } from "../../shared/markdown.ts"
import {
  formErrorText,
  isForm,
  MARKDOWN_OUTPUT,
  TEMPLATE_KIND,
  type TemplateFile,
  type TemplateInfo,
  titleOf,
  type Values,
} from "../../shared/template.ts"
import { templateRoute } from "../domain/routes.ts"
import { Forms } from "./Forms.ts"
import { bytesOf, DATA_BYTES, type RenderFile, renderOfRun, Shown } from "./Shown.ts"
import { Templates } from "./Templates.ts"

/** The run's wait while I have not answered. */
export const FORM_WAIT = "form"

/** The step of the run that reads its data: one script, once. */
const DATA_STEP = "data"

const failed = (message: Text) => new RunFailed({ message })

/** What a Markdown template gives. */
const MARKDOWN: OutputSpec = {
  name: MARKDOWN_OUTPUT,
  type: "markdown",
  label: TemplatesMessages.text("output.markdown"),
  description: "The text the template gives, in Markdown.",
}

const defOf = (one: TemplateInfo, scripts: ReadonlyArray<MyScript>): ReadonlyArray<ActionDef> => {
  const { file } = one
  if (file === null) return []
  const issues = [...one.issues, ...dataIssues(file, scripts, one.text)]
  return [
    {
      name: one.name,
      label: titleOf(one.name, file),
      description: literal(file.description),
      inputs: file.inputs,
      outputs: one.text === null ? (file.outputs ?? []) : [MARKDOWN],
      // Its run's page draws the text, to read and copy.
      ...(one.text === null ? {} : { output: { form: "fields" as const } }),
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
 * nothing by itself. A Markdown template waits for nobody: its run gives its text and ends.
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

  /** The template of the run as its folder is now, refused with problems. */
  const templateOf = (scope: RunScope) =>
    Effect.gen(function* () {
      const { file, issues, text } = yield* templates
        .read(scope.run.subject.name)
        .pipe(Effect.mapError((refused) => failed(refused.message)))
      if (
        file === null ||
        issues.length > 0 ||
        dataIssues(file, yield* scripts.list, text).length > 0
      ) {
        return yield* failed(TemplatesMessages.text("refused.issues"))
      }
      return { file, text }
    })

  /** What the run gives its template. */
  const givenTo = (scope: RunScope, file: TemplateFile) =>
    Effect.gen(function* () {
      // It holds what others wrote: what it gives back may be theirs.
      if (scope.inputs.some((one) => one.trust !== "own")) yield* scope.markOutside
      const inputs: Values = Object.fromEntries(scope.inputs.map((one) => [one.name, one.value]))
      return { inputs, ...(yield* dataOf(scope, file, inputs)) }
    })

  /** What the run shows, kept as it begins; found again after a restart. */
  const viewOf = (scope: RunScope, file: TemplateFile) =>
    Effect.gen(function* () {
      const id = renderOfRun(scope.run.id)
      const name = scope.run.subject.name
      const { inputs, data, run } = yield* givenTo(scope, file)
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
      const kept = yield* Effect.option(shown.render(renderOfRun(scope.run.id)))
      if (Option.isSome(kept)) return yield* waitOn(scope, kept.value)
      const { file, text } = yield* templateOf(scope)
      if (text === null) return yield* waitOn(scope, yield* viewOf(scope, file))
      const made = renderMarkdown(parseMarkdown(text), yield* givenTo(scope, file))
      if (made._tag === "Failed") return yield* failed(made.message)
      yield* scope.output(MARKDOWN_OUTPUT, made.text)
    })

  /** The view of the run on its card, until I answer. */
  const waitOn = (scope: RunScope, view: RenderFile) =>
    Effect.gen(function* () {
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
