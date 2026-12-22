/**
 * The form of a loop, pure: what I typed, what it gives (the inputs of a launch, the file of a loop
 * I keep), and what is missing or wrong. No React.
 */
import {
  issueText,
  type Text,
  type Value,
  type Workspace,
  type WorkspaceHint,
  workspacesFor,
} from "@daive/sdk/contracts"
import { LoopsMessages } from "../../messages.ts"
import {
  DOCUMENT_VERSION,
  inputsOf,
  LABEL_AT_MOST,
  LOOP_MODES,
  type LoopDocument,
} from "../../shared/document.ts"
import { isPlan, LOOP_INPUTS, type LoopInput, planOf } from "../../shared/loop.ts"

/** How it is done: the check succeeds, a number of its output is reached, or never (a watch). */
export type DoneWhen = "pass" | "number" | "watch"

/** What the form holds. A check or a number typed stays when `done` leaves it out. */
export interface LoopForm {
  readonly label: string
  readonly goal: string
  readonly done: DoneWhen
  readonly check: string
  readonly until: string
  readonly every: number | null
  readonly rounds: number | null
  readonly hours: number | null
  readonly dollars: number | null
  readonly mode: LoopDocument["mode"]
  readonly isolated: boolean
  /** Where it starts: this machine's, never in the file. */
  readonly workspace: string | null
  /** The only workspaces a loop I keep works in, in its file; none: every one. */
  readonly workspaces: ReadonlyArray<WorkspaceHint>
}

export const EMPTY_FORM: LoopForm = {
  label: "",
  goal: "",
  done: "number",
  check: "",
  until: "",
  every: null,
  rounds: LOOP_INPUTS.rounds.default,
  hours: LOOP_INPUTS.hours.default,
  dollars: LOOP_INPUTS.dollars.default,
  mode: "acceptEdits",
  isolated: false,
  workspace: null,
  workspaces: [],
}

/** The file the form gives: an emptied bound is its default. */
export const documentOf = (form: LoopForm): LoopDocument => {
  const written = (text: string) => (text.trim() === "" ? null : text.trim())
  return {
    version: DOCUMENT_VERSION,
    label: form.label.trim(),
    goal: form.goal.trim(),
    check: form.done === "watch" ? null : written(form.check),
    until: form.done === "number" ? written(form.until) : null,
    every: form.every,
    rounds: form.rounds ?? LOOP_INPUTS.rounds.default,
    hours: form.hours ?? LOOP_INPUTS.hours.default,
    dollars: form.dollars ?? LOOP_INPUTS.dollars.default,
    mode: form.mode,
    isolated: form.isolated,
    ...(form.workspaces.length === 0 ? {} : { workspaces: form.workspaces }),
  }
}

/** The inputs a launch of `loop:new` gets from the form. */
export const launchInputsOf = (form: LoopForm): Readonly<Record<string, Value>> =>
  inputsOf(documentOf(form))

const doneOf = (check: string | null, until: string | null): DoneWhen =>
  check === null ? "watch" : until === null ? "pass" : "number"

/** The form of a loop I keep, to start in `workspace`. */
export const formOfDocument = (document: LoopDocument, workspace: string | null): LoopForm => ({
  label: document.label,
  goal: document.goal,
  done: doneOf(document.check, document.until),
  check: document.check ?? "",
  until: document.until ?? "",
  every: document.every,
  rounds: document.rounds,
  hours: document.hours,
  dollars: document.dollars,
  mode: document.mode,
  isolated: document.isolated,
  workspace,
  workspaces: document.workspaces ?? [],
})

const isMode = (value: unknown): value is LoopDocument["mode"] =>
  LOOP_MODES.some((mode) => mode === value)

/** The form with the values a run had, to start it again in `workspace`. */
export const formOfInputs = (
  inputs: ReadonlyArray<LoopInput>,
  workspace: string | null,
): LoopForm => {
  const inputOf = (name: string) => inputs.find((input) => input.name === name)?.value
  const text = (name: string): string => {
    const value = inputOf(name)
    return typeof value === "string" ? value.trim() : ""
  }
  const number = (name: string, fallback: number | null): number | null => {
    const value = inputOf(name)
    return typeof value === "number" ? value : fallback
  }
  const mode = inputOf("mode")
  return {
    label: "",
    goal: text("goal"),
    done: doneOf(text("check") || null, text("until") || null),
    check: text("check"),
    until: text("until"),
    every: number("every", null),
    rounds: number("rounds", EMPTY_FORM.rounds),
    hours: number("hours", EMPTY_FORM.hours),
    dollars: number("dollars", EMPTY_FORM.dollars),
    mode: isMode(mode) ? mode : EMPTY_FORM.mode,
    isolated: inputOf("isolated") === true,
    workspace,
    workspaces: [],
  }
}

/** Where `loop` starts: `workspace` while it works there, else the only one it works in, if one. */
export const startIn = (
  workspace: string | null,
  loop: { readonly workspaces?: ReadonlyArray<WorkspaceHint> | undefined },
  all: ReadonlyArray<Workspace>,
): string | null => {
  const allowed = workspacesFor(loop, all)
  if (allowed.some((one) => one.id === workspace)) return workspace
  return allowed.length === 1 ? (allowed[0]?.id ?? null) : null
}

/** Whether the two forms hold the same loop, wherever each starts. */
export const sameLoop = (a: LoopForm, b: LoopForm): boolean =>
  (Object.keys(a) as ReadonlyArray<keyof LoopForm>).every(
    (field) =>
      field === "workspace" ||
      a[field] === b[field] ||
      (field === "workspaces" && JSON.stringify(a[field]) === JSON.stringify(b[field])),
  )

/** The fields a problem is about. */
export type FormField =
  | "label"
  | "goal"
  | "check"
  | "until"
  | "every"
  | "rounds"
  | "hours"
  | "dollars"
  | "workspace"

export interface FormIssue {
  readonly field: FormField
  readonly text: Text
  /** Nothing is written there yet: said once I try to start or save, not while I fill it in. */
  readonly missing: boolean
}

/**
 * What stops the form: to be started (`start`: it needs a workspace), or kept (`keep`: it needs a
 * name). In the order of the fields.
 */
export const formIssues = (
  form: LoopForm,
  to: { readonly start: boolean; readonly keep: boolean },
): ReadonlyArray<FormIssue> => {
  const t = LoopsMessages.text
  const document = documentOf(form)
  const missing: Array<FormIssue> = []
  if (to.keep && document.label === "") {
    missing.push({ field: "label", text: t("issue.label"), missing: true })
  }
  if (document.goal === "") missing.push({ field: "goal", text: t("issue.goal"), missing: true })
  if (form.done !== "watch" && document.check === null) {
    missing.push({ field: "check", text: t("issue.check"), missing: true })
  }
  if (form.done === "number" && document.until === null) {
    missing.push({ field: "until", text: t("issue.untilMissing"), missing: true })
  }
  if (to.start && form.workspace === null) {
    missing.push({ field: "workspace", text: t("issue.workspace"), missing: true })
  }
  const plan = planOf(Object.entries(inputsOf(document)).map(([name, value]) => ({ name, value })))
  const wrong = (isPlan(plan) ? [] : plan)
    .map((issue) => ({ field: (issue.at ?? "goal") as FormField, text: issueText(issue) }))
    // A field nothing is written in is said once, as missing; a number waits for its check.
    .filter(({ field }) => field !== "goal" && !(field === "until" && document.check === null))
    .map((issue) => ({ ...issue, missing: false }))
  const order: ReadonlyArray<FormField> = [
    "label",
    "goal",
    "workspace",
    "check",
    "until",
    "rounds",
    "hours",
    "dollars",
    "every",
  ]
  return [...missing, ...wrong].toSorted((a, b) => order.indexOf(a.field) - order.indexOf(b.field))
}

/** The name a loop is offered to be kept under: the first sentence of its goal. */
export const suggestedLabel = (goal: string): string =>
  (goal.trim().split(/[.!?](?:\s|$)|\n/)[0] ?? "").slice(0, LABEL_AT_MOST).trim()

/** The number I typed: `null` while empty, `NaN` for what is not one (its bound then says so). */
export const numberTyped = (text: string): number | null =>
  text.trim() === "" ? null : Number(text.trim().replace(",", "."))

/** What the preview of a launch chose (`Try it`): a number of the output is now the goal. */
export const chosen = (form: LoopForm, inputs: Readonly<Record<string, Value>>): LoopForm =>
  typeof inputs.until === "string" ? { ...form, done: "number", until: inputs.until } : form

/** What I typed in a form, and the file it was typed over (`null`: none, a new loop). */
export interface Typed {
  readonly form: LoopForm
  readonly base: string | null
}
