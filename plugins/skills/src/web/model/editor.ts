import type { Issue } from "@daive/sdk/contracts"
import { BODY_LINES_MAX, isNewSkillName, skillIssues } from "../../shared/rules.ts"
import {
  type DraftSkill,
  type FieldName,
  NO_FIELDS,
  PORTABLE_FIELDS,
  type SkillDetail,
  type SkillDraft,
  type SkillFields,
  type SkillPlace,
} from "../../shared/skill.ts"

/**
 * What the editor holds: the form's fields and body, or the raw text when the
 * frontmatter could not be read. `folder` is where it is saved: it follows the name on a new
 * skill, and on a rename.
 */
export interface EditorState {
  readonly mode: "form" | "raw"
  /** The folder the skill had, `null` for a new one. */
  readonly previous: string | null
  readonly fields: SkillFields
  readonly body: string
  readonly raw: string
}

export const stateOfDetail = (detail: SkillDetail): EditorState => ({
  mode: detail.state === "invalid" ? "raw" : "form",
  previous: detail.summary.folder,
  fields: detail.fields,
  body: detail.body,
  raw: detail.text,
})

/** A draft of a new skill: new, so its folder follows its name until saved. */
export const stateOfDraft = (draft: DraftSkill): EditorState => ({
  mode: draft.state === "invalid" ? "raw" : "form",
  previous: null,
  fields: draft.fields,
  body: draft.body,
  raw: draft.text,
})

export const stateOfNew = (fields: SkillFields, body: string): EditorState => ({
  mode: "form",
  previous: null,
  fields,
  body,
  raw: "",
})

/**
 * The state with its name set to `name`. On a new skill, what the starting point wrote with the
 * old name follows it: the first heading, and `/old` in the description.
 */
export const withName = (state: EditorState, name: string): EditorState => {
  const old = state.fields.name ?? ""
  const fields = { ...state.fields, name }
  if (state.previous !== null || old === "") return { ...state, fields }
  const heading = `# ${old}`
  const body =
    state.body === heading || state.body.startsWith(`${heading}\n`)
      ? `# ${name}${state.body.slice(heading.length)}`
      : state.body
  const description =
    fields.description === null ? null : fields.description.replaceAll(`/${old} `, `/${name} `)
  return { ...state, fields: { ...fields, description }, body }
}

/** The folder a save writes to. */
export const folderOf = (state: EditorState, initial: EditorState): string => {
  const name = (state.fields.name ?? "").trim()
  if (state.previous === null) return name
  if (state.mode === "raw") return state.previous
  const renamed = name !== (initial.fields.name ?? "").trim() && isNewSkillName(name)
  return renamed ? name : state.previous
}

/** `text` trimmed, `null` when empty. */
const textOrNull = (text: string | null): string | null =>
  text === null || text.trim() === "" ? null : text

const listOrNull = (list: ReadonlyArray<string> | null): ReadonlyArray<string> | null => {
  if (list === null) return null
  const kept = list.map((one) => one.trim()).filter((one) => one !== "")
  return kept.length === 0 ? null : kept
}

/** The fields as the file holds them: empty texts and lists left out. */
export const cleanFields = (fields: SkillFields): SkillFields => ({
  ...fields,
  name: textOrNull(fields.name)?.trim() ?? null,
  description: textOrNull(fields.description),
  whenToUse: textOrNull(fields.whenToUse),
  argumentHint: textOrNull(fields.argumentHint),
  arguments: listOrNull(fields.arguments),
  allowedTools: listOrNull(fields.allowedTools),
  disallowedTools: listOrNull(fields.disallowedTools),
  model: textOrNull(fields.model),
  effort: textOrNull(fields.effort),
  context: textOrNull(fields.context),
  agent: textOrNull(fields.agent),
  hooks: textOrNull(fields.hooks),
  paths: listOrNull(fields.paths),
  shell: textOrNull(fields.shell),
  metadata:
    fields.metadata === null
      ? null
      : (() => {
          const kept = fields.metadata.filter((one) => one.key.trim() !== "")
          return kept.length === 0 ? null : kept
        })(),
  license: textOrNull(fields.license),
  compatibility: textOrNull(fields.compatibility),
})

/** What the save sends. */
export const draftOf = (state: EditorState, initial: EditorState): SkillDraft =>
  state.mode === "raw"
    ? { _tag: "Raw", folder: folderOf(state, initial), text: state.raw }
    : {
        _tag: "Form",
        folder: folderOf(state, initial),
        fields: cleanFields(state.fields),
        body: state.body,
      }

/** Whether something changed since the editor opened. */
export const isDirty = (state: EditorState, initial: EditorState): boolean =>
  JSON.stringify(draftOf(state, initial)) !== JSON.stringify(draftOf(initial, initial))

/** The problems of the form, as Claude Code would see the skill once saved. */
export const editorIssues = (
  state: EditorState,
  initial: EditorState,
  place: SkillPlace,
): ReadonlyArray<Issue> =>
  state.mode === "raw"
    ? []
    : skillIssues({
        place,
        folderName: folderOf(state, initial),
        synced: false,
        fields: cleanFields(state.fields),
        body: state.body,
      })

/** How many lines the body has, and whether that is past what Claude Code advises. */
export const bodyLines = (body: string): { readonly count: number; readonly tooLong: boolean } => {
  const count = body === "" ? 0 : body.split("\n").length
  return { count, tooLong: count > BODY_LINES_MAX }
}

/** Whether the skill uses only the open standard's fields, and works outside Claude Code. */
export const isPortable = (fields: SkillFields): boolean =>
  (Object.keys(NO_FIELDS) as Array<FieldName>).every(
    (field) => PORTABLE_FIELDS.includes(field) || cleanFields(fields)[field] === null,
  )

/** The listing Claude Code reads: description and `when_to_use`, counted together. */
export const listingLength = (fields: SkillFields): number =>
  (fields.description ?? "").length + (fields.whenToUse ?? "").length

/** What "Insert" puts at the cursor, the declared arguments after the built-in ones. */
export const insertions = (declared: ReadonlyArray<string>): ReadonlyArray<string> => [
  "$ARGUMENTS",
  "$ARGUMENTS[0]",
  "$0",
  ...declared.map((name) => `$${name}`),
  ...["CLAUDE_SKILL_DIR", "CLAUDE_PROJECT_DIR", "CLAUDE_SESSION_ID", "CLAUDE_EFFORT"].map(
    (name) => `\${${name}}`,
  ),
  "!`command`",
  "```!\ncommand\n```",
]

/** `text` with `insert` put in place of the selection `[start, end)`, and where the cursor goes. */
export const insertAt = (
  text: string,
  start: number,
  end: number,
  insert: string,
): { readonly text: string; readonly cursor: number } => ({
  text: `${text.slice(0, start)}${insert}${text.slice(end)}`,
  cursor: start + insert.length,
})

/** The sections of the form, in order. */
export const SECTIONS = [
  "identity",
  "invocation",
  "instructions",
  "execution",
  "tools",
  "activation",
  "advanced",
  "files",
] as const
export type SectionId = (typeof SECTIONS)[number]

/** The steps the form shows them in, one at a time; `review` shows the file it writes. */
export const STEPS = {
  identity: ["identity", "invocation"],
  instructions: ["instructions", "files"],
  execution: ["execution", "tools", "activation"],
  advanced: ["advanced"],
  review: [],
} as const satisfies Record<string, ReadonlyArray<SectionId>>
export type StepId = keyof typeof STEPS

export const STEP_IDS = [
  "identity",
  "instructions",
  "execution",
  "advanced",
  "review",
] as const satisfies ReadonlyArray<StepId>

/** The step `section` is in. */
export const stepOf = (section: SectionId): StepId =>
  STEP_IDS.find((step) => STEPS[step].some((one) => one === section)) ?? "identity"

/** Where an issue's field lies. */
export const sectionOfField = (at: string | undefined): SectionId => {
  switch (at) {
    case "name":
    case "description":
    case "whenToUse":
      return "identity"
    case "arguments":
    case "argumentHint":
    case "disableModelInvocation":
    case "userInvocable":
      return "invocation"
    case "body":
      return "instructions"
    case "agent":
    case "background":
    case "context":
    case "model":
    case "effort":
    case "shell":
      return "execution"
    case "allowedTools":
    case "disallowedTools":
      return "tools"
    case "paths":
      return "activation"
    case "hooks":
    case "metadata":
    case "license":
    case "compatibility":
      return "advanced"
    default:
      return "identity"
  }
}

/** Whether `section` says something: only its fields that would be written count. */
export const isFilled = (state: EditorState, section: SectionId): boolean => {
  if (section === "instructions") return state.body.trim() !== ""
  const fields = cleanFields(state.fields)
  return (Object.keys(NO_FIELDS) as Array<FieldName>).some(
    (field) => fields[field] !== null && sectionOfField(field) === section,
  )
}

export const sectionAnchor = (section: SectionId) => `skill-${section}`
