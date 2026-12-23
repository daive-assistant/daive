import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  dataIssues,
  inputsOf,
  isForm,
  isMarkdown,
  scriptInputs,
  type TemplateFile,
  type TemplateInfo,
  type Values,
} from "@daive/plugin-templates/shared"
import {
  assignable,
  type Binding,
  checkValue,
  type FieldInfo,
  type FieldType,
  type InputSpec,
  type Issue,
  isRequired,
  issueOf,
  type TargetKindInfo,
  type Value,
} from "@daive/sdk/contracts"
import { PagesMessages } from "../messages.ts"
import type { InputSource, PageDocument } from "./page.ts"

const t = PagesMessages.text

/** What a page is judged with: its view and its script as they are now, and what the project has. */
export interface PageParts {
  /** `null`: no template has the name it gives. */
  readonly view: Pick<TemplateInfo, "file" | "issues"> | null
  /** `null`: it names none, or no script has that name. */
  readonly script: MyScript | null
  readonly scripts: ReadonlyArray<MyScript>
  readonly kinds: ReadonlyArray<Pick<TargetKindInfo, "kind" | "fields">>
}

/** What the script of a page takes its inputs from: a form's outputs, or a view's own inputs. */
export const givenBy = (
  view: TemplateFile,
): ReadonlyArray<{ readonly name: string; readonly type: FieldType }> =>
  isForm(view) ? (view.outputs ?? []) : view.inputs

/** Where the input `input` of the view takes its value: as the page says, else by its name. */
export const sourceOfInput = (
  document: PageDocument,
  input: Pick<InputSpec, "name" | "type">,
  fields: ReadonlyArray<FieldInfo>,
): InputSource | null => {
  const said = document.inputs?.[input.name]
  if (said !== undefined) return said
  const field = fields.find((one) => one.name === input.name)
  return field !== undefined && assignable(field.type, input.type) ? { field: field.name } : null
}

/** What each input of the script takes, by name: as the page says, else what has its name. */
export const scriptMapping = (
  document: PageDocument,
  view: TemplateFile,
  script: Pick<MyScript, "inputs">,
): Readonly<Record<string, string>> => {
  const given = givenBy(view)
  const named = script.inputs.flatMap((input) =>
    given.some((one) => one.name === input.name && assignable(one.type, input.type))
      ? [[input.name, input.name] as const]
      : [],
  )
  return { ...Object.fromEntries(named), ...document.scriptInputs }
}

/** What plugs `script` onto a target of `kind`: it is then launched on it, as from its menu. */
export const bindingOn = (
  script: Pick<MyScript, "bindings">,
  kind: string | undefined,
): Binding | undefined =>
  kind === undefined
    ? undefined
    : (script.bindings.find((one) => one.kind === kind) ??
      script.bindings.find((one) => one.kind === "*"))

/** Whether the target gives the script's input `input` by itself. */
const boundTo = (binding: Binding | undefined, input: InputSpec): boolean =>
  binding !== undefined &&
  (binding.inputs?.[input.name] !== undefined ||
    (typeof input.type === "object" && "target" in input.type))

const inputIssues = (
  document: PageDocument,
  view: TemplateFile,
  fields: ReadonlyArray<FieldInfo>,
): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  for (const [name, source] of Object.entries(document.inputs ?? {})) {
    const at = `inputs.${name}`
    const input = view.inputs.find((one) => one.name === name)
    if (input === undefined) {
      issues.push(issueOf(t("issue.inputUnknown", { name }), at))
    } else if ("value" in source) {
      const found = checkValue(input.type, source.value)
      if (found !== null) issues.push({ ...found, at })
    } else if (document.target === undefined) {
      issues.push(issueOf(t("issue.inputNoTarget", { name }), at))
    } else {
      const field = fields.find((one) => one.name === source.field)
      if (field === undefined) {
        issues.push(issueOf(t("issue.fieldUnknown", { name, field: source.field }), at))
      } else if (!assignable(field.type, input.type)) {
        issues.push(issueOf(t("issue.fieldType", { name, field: source.field }), at))
      }
    }
  }
  for (const input of view.inputs) {
    if (
      isRequired(input) &&
      input.default === undefined &&
      sourceOfInput(document, input, fields) === null
    ) {
      issues.push(issueOf(t("issue.inputMissing", { name: input.name }), `inputs.${input.name}`))
    }
  }
  return issues
}

const scriptIssues = (
  document: PageDocument,
  view: TemplateFile,
  script: MyScript,
): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  const { name } = script
  if (script.issues.length > 0) issues.push(issueOf(t("issue.scriptIssues", { name }), "script"))
  if (!isForm(view)) {
    if (view.data !== undefined) issues.push(issueOf(t("issue.dataTwice"), "script"))
    // It runs as the page opens: opening a page writes nothing.
    if (script.writes.length > 0) issues.push(issueOf(t("issue.dataWrites", { name }), "script"))
  }
  const given = givenBy(view)
  for (const [input, from] of Object.entries(document.scriptInputs ?? {})) {
    const at = `scriptInputs.${input}`
    const spec = script.inputs.find((one) => one.name === input)
    const source = given.find((one) => one.name === from)
    if (spec === undefined) {
      issues.push(issueOf(t("issue.scriptInputUnknown", { name, input }), at))
    } else if (source === undefined) {
      issues.push(issueOf(t("issue.answerUnknown", { input, from }), at))
    } else if (!assignable(source.type, spec.type)) {
      issues.push(issueOf(t("issue.answerType", { input, from }), at))
    }
  }
  const mapping = scriptMapping(document, view, script)
  const binding = bindingOn(script, document.target)
  for (const input of script.inputs) {
    if (
      isRequired(input) &&
      input.default === undefined &&
      mapping[input.name] === undefined &&
      !boundTo(binding, input)
    ) {
      issues.push(
        issueOf(
          t("issue.scriptInputMissing", { name, input: input.name }),
          `scriptInputs.${input.name}`,
        ),
      )
    }
  }
  return issues
}

/** What is wrong with a page, by field (`at`): it opens on them instead of its view. Pure. */
export const pageIssues = (document: PageDocument, parts: PageParts): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  if (document.title.trim() === "") issues.push(issueOf(t("issue.titleEmpty"), "title"))
  const kind = parts.kinds.find((one) => one.kind === document.target)
  if (document.target !== undefined && kind === undefined) {
    issues.push(issueOf(t("issue.targetUnknown", { kind: document.target }), "target"))
  }
  const { view, script } = parts
  if (document.script !== undefined && script === null) {
    issues.push(issueOf(t("issue.scriptUnknown", { name: document.script }), "script"))
  }
  const file = view?.file ?? null
  if (view === null) {
    issues.push(
      document.view === undefined
        ? issueOf(t("issue.noView"), "view")
        : issueOf(t("issue.viewUnknown", { name: document.view }), "view"),
    )
    return issues
  }
  if (view.issues.length > 0) issues.push(issueOf(t("issue.viewIssues"), "view"))
  if (file === null) return issues
  if (isMarkdown(file)) return [...issues, issueOf(t("issue.viewMarkdown"), "view")]
  issues.push(
    ...dataIssues(file, parts.scripts, null).map((one) => ({ ...one, at: `view.${one.at ?? ""}` })),
    ...inputIssues(document, file, kind?.fields ?? []),
  )
  if (script !== null) issues.push(...scriptIssues(document, file, script))
  else if (document.script === undefined && isForm(file)) {
    issues.push(issueOf(t("issue.formAlone"), "script"))
  }
  return issues
}

/**
 * What the script of a page is launched with, from what the view gives (`given`: a form's answers,
 * checked against what it declares; a view's inputs), each checked against the script's input it
 * goes to. An issue: nothing is launched.
 */
export const scriptLaunchOf = (
  document: PageDocument,
  view: TemplateFile,
  script: MyScript,
  given: Values,
): { readonly inputs: Values; readonly issues: ReadonlyArray<Issue> } => {
  const mapping = scriptMapping(document, view, script)
  const binding = bindingOn(script, document.target)
  const inputs: Record<string, Value> = {}
  const issues: Array<Issue> = []
  for (const input of script.inputs) {
    const from = mapping[input.name]
    const value = from === undefined ? null : (given[from] ?? null)
    if (value === null || value === "") {
      if (isRequired(input) && input.default === undefined && !boundTo(binding, input)) {
        issues.push(issueOf(t("issue.answerMissing", { input: input.name }), from ?? input.name))
      }
      continue
    }
    const found = checkValue(input.type, value)
    if (found === null) inputs[input.name] = value
    else issues.push({ ...found, at: from ?? input.name })
  }
  return { inputs, issues }
}

/** The view's inputs of a page: what I wrote, what the target gave (`prefilled`), its defaults. */
export const viewInputsOf = (
  document: PageDocument,
  view: TemplateFile,
  prefilled: Values,
): { readonly inputs: Values; readonly issues: ReadonlyArray<Issue> } => {
  const given: Record<string, Value> = {}
  for (const { name } of view.inputs) {
    const source = document.inputs?.[name]
    const value = source !== undefined && "value" in source ? source.value : prefilled[name]
    if (value !== undefined) given[name] = value
  }
  return inputsOf(view.inputs, given)
}

/**
 * The script a view reads its data from when it opens, with what it is launched with: the page's
 * own for a view that only shows, else the one its template names. `null`: it reads none.
 */
export const dataLaunchOf = (
  document: PageDocument,
  view: TemplateFile,
  script: MyScript | null,
  scripts: ReadonlyArray<MyScript>,
  inputs: Values,
): {
  readonly script: MyScript
  readonly inputs: Values
  readonly issues: ReadonlyArray<Issue>
} | null => {
  if (view.data !== undefined) {
    const named = scripts.find((one) => one.name === view.data?.script)
    return named === undefined
      ? null
      : { script: named, inputs: scriptInputs(view, named, inputs), issues: [] }
  }
  return isForm(view) || script === null
    ? null
    : { script, ...scriptLaunchOf(document, view, script, inputs) }
}
