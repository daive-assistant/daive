import { MyScripts } from "@daive/plugin-scripts/server"
import { type Issue, isRequired, issueOf, type Text } from "@daive/sdk/contracts"
import { SessionTools } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { TemplatesMessages } from "../../messages.ts"
import { dataIssues, inputsOf, scriptInputs } from "../../shared/issues.ts"
import { parseMarkdown, renderMarkdown } from "../../shared/markdown.ts"
import { TemplatesPlugin } from "../../shared/plugin.ts"
import type { Problem } from "../../shared/rpcs.ts"
import { isForm, isMarkdown, type TemplateFile, type Values } from "../../shared/template.ts"
import { bytesOf, DATA_BYTES, Shown } from "./Shown.ts"
import { Templates } from "./Templates.ts"

const wordsOf = (text: Text): string => ("literal" in text ? text.literal : text.key)

/** The problems of what the model gave, for the model: where, and which. */
const saidOf = (issues: ReadonlyArray<Issue>): string =>
  issues.map((one) => `${one.at ?? "?"}: ${one.code}`).join("; ")

const problemsFor = (problems: ReadonlyArray<Problem>): string =>
  problems.map((one) => `${one.file ?? "src"}:${one.line ?? "?"}: ${one.message}`).join("; ")

/** What the model reads of a template's inputs. */
const inputsFor = (file: TemplateFile) =>
  file.inputs.map((one) => ({
    name: one.name,
    type: one.type,
    label: wordsOf(one.label),
    ...(one.help === undefined ? {} : { help: wordsOf(one.help) }),
    required: isRequired(one) && one.default === undefined,
    ...(one.default === undefined ? {} : { default: one.default }),
  }))

/**
 * The tools every session has: my templates, and showing one in the conversation. Showing gives the
 * card its number alone (`Shown`): what the view holds is read by the card, not by the model.
 */
export const ConversationTools = Layer.effectDiscard(
  Effect.gen(function* () {
    const templates = yield* Templates
    const shown = yield* Shown
    const scripts = yield* MyScripts
    const tools = yield* SessionTools

    yield* tools.register(TemplatesPlugin.tools.list, {
      everywhere: true,
      label: TemplatesMessages.text("tool.list"),
      handler: () =>
        Effect.map(templates.list, (all) =>
          all.flatMap((one) =>
            // A form is filled in by a run (a workflow, the menu), never shown by Claude.
            one.file === null || isForm(one.file)
              ? []
              : [
                  {
                    name: one.name,
                    label: one.file.label,
                    shows: one.file.description,
                    inputs: inputsFor(one.file),
                    data:
                      one.file.data !== undefined
                        ? `from the person's script ${one.file.data.script}`
                        : isMarkdown(one.file)
                          ? "none: its inputs hold everything"
                          : "from you: pass `data`, in the shape of its samples",
                  },
                ],
          ),
        ),
    })

    yield* tools.register(TemplatesPlugin.tools.render, {
      everywhere: true,
      label: TemplatesMessages.text("tool.render"),
      handler: ({ name, inputs: given = {}, data: passed }, call) =>
        Effect.gen(function* () {
          const fail = (message: string) => Effect.fail({ message })
          const folder = yield* templates.read(name).pipe(
            Effect.mapError(() => ({
              message: `No template is named ${name}: call templates_list.`,
            })),
          )
          const { file, text } = folder
          if (file === null) return yield* fail(`The template ${name} cannot be read.`)
          if (isForm(file)) {
            return yield* fail(
              `${name} is a form: the person fills it in from a workflow, or launches it as the action template:${name}.`,
            )
          }
          const unknown = Object.keys(given).filter(
            (one) => !file.inputs.some((input) => input.name === one),
          )
          if (unknown.length > 0) {
            return yield* fail(`${name} has no input named ${unknown.join(", ")}.`)
          }
          const { inputs, issues } = inputsOf(file.inputs, given)
          if (issues.length > 0) return yield* fail(`Its inputs are wrong. ${saidOf(issues)}`)

          let data: Values = passed ?? {}
          let run: string | null = null
          let forModel: Readonly<Record<string, unknown>> = {}
          if (text !== null && folder.issues.length > 0) {
            return yield* fail(`Its text has problems. ${saidOf(folder.issues)}`)
          }
          if (text !== null && file.data === undefined && passed !== undefined) {
            return yield* fail(`${name} takes no data: its inputs hold everything.`)
          }
          if (file.data !== undefined) {
            if (passed !== undefined) {
              return yield* fail(
                `The data of ${name} comes from the script ${file.data.script}: call it without data.`,
              )
            }
            const mine = yield* scripts.list
            const wrong = dataIssues(file, mine, text)
            const script = mine.find((one) => one.name === file.data?.script)
            if (script === undefined || wrong.length > 0) {
              return yield* fail(`Its data cannot be read. ${saidOf(wrong)}`)
            }
            if (call.launch === undefined) {
              return yield* fail("Its script cannot run from here.")
            }
            const ended = yield* call.launch({
              subject: { kind: "script", name: script.name },
              inputs: scriptInputs(file, script, inputs),
            })
            run = ended.run
            if (ended.status !== "succeeded") {
              return { shown: false, script: ended.forModel }
            }
            data = ended.outputs
            forModel = { script: { name: script.name, status: ended.status } }
          }
          if (bytesOf(data) > DATA_BYTES) {
            return yield* fail("Its data is too large to show: 2 MB at most.")
          }
          const render = { template: name, title: file.label.trim() || name, inputs, data, run }
          if (text !== null) {
            const made = renderMarkdown(parseMarkdown(text), { inputs, data })
            if (made._tag === "Failed") {
              return yield* fail(`It gives no text. ${saidOf([issueOf(made.message)])}`)
            }
            const markdown = { text: made.text, digest: folder.digest }
            const id = yield* shown.keepRender({ ...render, markdown })
            return { shown: true, view: id, template: name, ...forModel }
          }
          // Shown with its last compilation; one never compiled here (a teammate's) is, now.
          if ((yield* shown.current)[name] === undefined) {
            const made = yield* templates
              .compile(name)
              .pipe(Effect.mapError(() => ({ message: "It could not be compiled: try again." })))
            if (made._tag === "Failed") {
              return yield* fail(`Its code does not compile. ${problemsFor(made.problems)}`)
            }
          }
          const compiled = (yield* shown.current)[name]
          if (compiled === undefined) return yield* fail(`The template ${name} is gone.`)
          const id = yield* shown.keepRender({ ...render, compiled })
          return { shown: true, view: id, template: name, ...forModel }
        }),
    })
  }),
)
