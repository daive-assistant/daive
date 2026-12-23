import {
  type CatalogSnapshot,
  DEFAULT_LATE,
  fingerprint,
  hintOfWorkspace,
  type Issue,
  isLiteral,
  issueOf,
  type LatePolicy,
  launchableOf,
  parseSubjectKey,
  subjectKey,
  unfitInputs,
  type Value,
  type When,
  type Workspace,
} from "@daive/sdk/contracts"
import { ScheduleMessages } from "../../messages.ts"
import { actionInfoOf } from "../../shared/actions.ts"
import {
  DOCUMENT_VERSION,
  ISSUE_CODES,
  LABEL_AT_MOST,
  NEW_SESSION,
  type ScheduleDocument,
  scheduleIssues,
  textOf,
} from "../../shared/document.ts"
import type { Sentence } from "../../shared/sentence.ts"

/** The sections of the editor, in their order. */
export const SECTIONS = ["identity", "when", "what", "where", "starts"] as const
export type SectionId = (typeof SECTIONS)[number]

/** The steps the form shows them in, one at a time, in their order; `review` sums up. */
export const STEPS = {
  when: ["identity", "when"],
  what: ["what", "where"],
  starts: ["starts"],
  review: [],
} as const satisfies Record<string, ReadonlyArray<SectionId>>
export type StepId = keyof typeof STEPS

export const STEP_IDS = [
  "when",
  "what",
  "starts",
  "review",
] as const satisfies ReadonlyArray<StepId>

/** The step `section` is in. */
export const stepOf = (section: SectionId): StepId =>
  STEP_IDS.find((step) => STEPS[step].some((one) => one === section)) ?? "when"

/** What the editor holds: the document as I type it, the one it started from, its file's digest. */
export interface EditorDraft {
  readonly document: ScheduleDocument
  /** The document the file holds, or the one a new schedule starts with. */
  readonly saved: ScheduleDocument
  /** The digest of the file `saved` was read from; `null`: not on disk. */
  readonly base: string | null
}

/** A new schedule: every weekday at 09:00, in my only workspace when I have one, nothing to run yet. */
export const emptyDocument = (workspaces: ReadonlyArray<Workspace>): ScheduleDocument => {
  const [only, ...others] = workspaces
  return {
    version: DOCUMENT_VERSION,
    label: "",
    when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["09:00"] },
    action: "",
    inputs: {},
    ...(only === undefined || others.length > 0 ? {} : { workspace: hintOfWorkspace(only) }),
  }
}

/** The editor on `document`, as it is on disk (`base`) or not yet. */
export const draftOf = (document: ScheduleDocument, base: string | null): EditorDraft => ({
  document,
  saved: document,
  base,
})

export const sameDocument = (a: ScheduleDocument, b: ScheduleDocument): boolean =>
  textOf(a) === textOf(b)

export const isDirty = (draft: EditorDraft): boolean => !sameDocument(draft.document, draft.saved)

/** A copy of `source` under `label`, cut to what a label holds. */
export const copyOf = (source: ScheduleDocument, label: string): ScheduleDocument => ({
  ...source,
  label: label.slice(0, LABEL_AT_MOST).trim(),
})

/**
 * `document` with `late`; the default is left out of a file that did not say it, so that a save
 * changes nothing else.
 */
export const withLate = (
  document: ScheduleDocument,
  late: LatePolicy,
  saved: ScheduleDocument,
): ScheduleDocument => {
  const { late: _, ...rest } = document
  const isDefault = fingerprint(late as Value) === fingerprint(DEFAULT_LATE as Value)
  return isDefault && saved.late === undefined ? rest : { ...rest, late }
}

/** `document` as it is saved: without a workspace when its action needs none (`anywhere`). */
export const savedOf = (document: ScheduleDocument, anywhere: boolean): ScheduleDocument => {
  const { workspace: _, ...rest } = document
  return { ...(anywhere ? rest : document), label: document.label.trim() }
}

/** `document` run in `workspace`, as another machine finds it. */
export const withWorkspace = (
  document: ScheduleDocument,
  workspace: Workspace,
): ScheduleDocument => ({ ...document, workspace: hintOfWorkspace(workspace) })

/**
 * `document` filled with what a sentence says: only what it says, the rest stays. A sentence that
 * names no action and holds no more words than its moment leaves the action alone.
 */
export const withSentence = (
  document: ScheduleDocument,
  read: Sentence,
  workspaces: ReadonlyArray<Workspace>,
): ScheduleDocument => {
  const saysWhat = read.action !== NEW_SESSION || read.inputs.message !== undefined
  const workspace = workspaces.find((one) => one.id === read.workspace)
  return {
    ...document,
    ...(read.when === null ? {} : { when: read.when.when }),
    ...(saysWhat ? { action: read.action, inputs: read.inputs } : {}),
    ...(read.label === ""
      ? {}
      : { label: read.label.slice(0, 1).toUpperCase() + read.label.slice(1) }),
    ...(workspace === undefined ? {} : { workspace: hintOfWorkspace(workspace) }),
  }
}

/** The objects and lists it starts its action with that do not fit their type yet. */
const unfitOf = (document: ScheduleDocument, catalog: CatalogSnapshot | null) => {
  const subject = parseSubjectKey(document.action)
  const action =
    catalog === null || subject === null ? undefined : launchableOf(catalog.launchables, subject)
  return action === undefined ? [] : unfitInputs(action, document.inputs)
}

/**
 * What keeps `document` from being saved: the file's own problems, a workspace, which a file
 * may lack and a schedule needs to run unless its action works in none, and the objects and lists it starts its action with.
 */
export const editorIssues = (
  document: ScheduleDocument,
  catalog: CatalogSnapshot | null,
  zone: string,
  now: number,
): ReadonlyArray<Issue> => [
  ...scheduleIssues(document, actionInfoOf(catalog, document.action), zone, now),
  ...(document.workspace === undefined && actionInfoOf(catalog, document.action)?.anywhere !== true
    ? [issueOf(ScheduleMessages.text("issue.noWorkspace"), "workspace")]
    : []),
  ...unfitOf(document, catalog).map((input) =>
    issueOf(
      ScheduleMessages.text("issue.inputWrong", {
        input: isLiteral(input.label) ? input.label.literal : input.name,
      }),
      "inputs",
    ),
  ),
]

/** Whether `issue` only says that a one-time run is a launch: the editor launches it instead. */
export const isOnce = (issue: Issue): boolean => issue.code === ISSUE_CODES.once

/** The section an issue shows in. */
export const sectionOf = (issue: Issue): SectionId => {
  switch (issue.at) {
    case "when":
      return "when"
    case "action":
    case "inputs":
      return "what"
    case "workspace":
      return "where"
    case "late":
      return "starts"
    default:
      return "identity"
  }
}

/** Whether `section` holds what it needs; `anywhere`: its action needs no workspace. */
export const isFilled = (
  document: ScheduleDocument,
  section: SectionId,
  anywhere: boolean,
): boolean => {
  switch (section) {
    case "identity":
      return document.label.trim() !== ""
    case "what":
      return document.action !== ""
    case "where":
      return anywhere || document.workspace !== undefined
    default:
      return true
  }
}

/** The action `subject` names, in place of the one there: its inputs are its own. */
export const withAction = (
  document: ScheduleDocument,
  subject: { readonly kind: string; readonly name: string },
): ScheduleDocument => {
  const action = subjectKey(subject)
  return action === document.action ? document : { ...document, action, inputs: {} }
}

export const withWhen = (document: ScheduleDocument, when: When): ScheduleDocument => ({
  ...document,
  when,
})
