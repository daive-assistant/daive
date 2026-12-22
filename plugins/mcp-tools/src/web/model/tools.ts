import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  type FieldType,
  type Issue,
  isListType,
  isRecordType,
  issueOf,
  type RunSummary,
  type Subject,
  type Text,
} from "@daive/sdk/contracts"
import { foldText } from "@daive/sdk/ui"
import { toolIssues } from "../../shared/issues.ts"
import type { ScriptChoice, ToolEntry } from "../../shared/rpcs.ts"
import { TOOL_VERSION, type ToolDocument, toolNameFor } from "../../shared/tool.ts"

/** What the pages make of my tools. Pure. */

/** A tool as I write it, before it is saved. */
export interface Draft {
  readonly name: string
  readonly document: ToolDocument
}

const literalOf = (text: Text): string => ("literal" in text ? text.literal : "")

/** The definition `Promote a script` starts from: the script's own words, a name still free. */
export const draftOfScript = (script: MyScript, taken: ReadonlySet<string>): Draft => ({
  name: toolNameFor(script.name, taken),
  document: {
    version: TOOL_VERSION,
    script: script.name,
    label: literalOf(script.label) || script.name,
    description: script.description,
    writes: script.effects !== "read",
  },
})

/** `document` as its file keeps it: trimmed, and without what it leaves to the defaults. */
export const cleanDocument = (document: ToolDocument): ToolDocument => {
  const parameters = Object.fromEntries(
    Object.entries(document.parameters ?? {}).flatMap(([name, text]) =>
      text.trim() === "" ? [] : [[name, text.trim()]],
    ),
  )
  const group = document.group?.trim() ?? ""
  return {
    version: TOOL_VERSION,
    script: document.script,
    label: document.label.trim(),
    description: document.description.trim(),
    ...(Object.keys(parameters).length === 0 ? {} : { parameters }),
    writes: document.writes !== false,
    ...(document.outside === true ? { outside: true } : {}),
    ...(document.confirm === true ? { confirm: true } : {}),
    ...(document.everywhere === true ? { everywhere: true } : {}),
    ...(document.timeout === undefined ? {} : { timeout: document.timeout }),
    ...(group === "" ? {} : { group }),
  }
}

/** Whether `draft` differs from what is saved. */
export const isDirty = (draft: Draft, saved: Draft): boolean =>
  draft.name !== saved.name ||
  JSON.stringify(cleanDocument(draft.document)) !== JSON.stringify(cleanDocument(saved.document))

/** What is wrong with `draft`, by field, as the server would say it. */
export const draftIssues = (
  draft: Draft,
  script: MyScript | null,
  taken: ReadonlySet<string>,
  nameTaken: (name: string) => Text,
): ReadonlyArray<Issue> => [
  ...toolIssues(draft.name, cleanDocument(draft.document), script),
  ...(taken.has(draft.name) ? [issueOf(nameTaken(draft.name), "name")] : []),
]

export type ToolFilter = "all" | "everywhere" | "actions" | "attention"
export const TOOL_FILTERS: ReadonlyArray<ToolFilter> = ["all", "everywhere", "actions", "attention"]

/** No session has it, or it asks for a look at its script: what I should see first. */
export const toLookAt = (tool: ToolEntry): boolean =>
  tool.issues.length > 0 || tool.standing !== "accepted" || tool.script?.approved === false

/** Whether the sessions are given it. */
export const isGiven = (tool: ToolEntry): boolean =>
  tool.document !== null && tool.issues.length === 0 && tool.standing === "accepted"

export const labelOf = (tool: ToolEntry): string => tool.document?.label.trim() || tool.name

/** The tools `filter` keeps whose name, words, script or group match `query`. */
export const filterTools = (
  tools: ReadonlyArray<ToolEntry>,
  query: string,
  filter: ToolFilter,
  users: ReadonlyMap<string, ReadonlyArray<ToolUser>>,
): ReadonlyArray<ToolEntry> => {
  const needle = foldText(query.trim())
  return tools.filter((tool) => {
    const { document } = tool
    if (filter === "everywhere" && document?.everywhere !== true) return false
    if (filter === "actions" && (users.get(tool.name) ?? []).length === 0) return false
    if (filter === "attention" && !toLookAt(tool)) return false
    return (
      needle === "" ||
      foldText(
        [
          tool.name,
          document?.label,
          document?.description,
          document?.script,
          document?.group,
          tool.script === null ? "" : literalOf(tool.script.label),
        ].join(" "),
      ).includes(needle)
    )
  })
}

export const groupOf = (tool: ToolEntry): string => tool.document?.group?.trim() ?? ""

/** The tools by group, those of none last, each by its label. */
export const inGroups = (tools: ReadonlyArray<ToolEntry>): ReadonlyArray<ToolEntry> =>
  tools.toSorted((a, b) => {
    const [one, other] = [groupOf(a), groupOf(b)]
    if (one !== other) return one === "" ? 1 : other === "" ? -1 : one.localeCompare(other)
    return labelOf(a).localeCompare(labelOf(b))
  })

/** The groups my tools have. */
export const groupsOf = (tools: ReadonlyArray<ToolEntry>): ReadonlyArray<string> =>
  [...new Set(tools.map(groupOf))].filter((group) => group !== "").toSorted()

/** The scripts worth suggesting: they can be promoted, are not yet, and give back a value. */
export const promotable = (scripts: ReadonlyArray<ScriptChoice>): ReadonlyArray<MyScript> =>
  scripts
    .filter(
      (one) =>
        one.blockers.length === 0 && one.promotedAs.length === 0 && one.script.outputs.length > 0,
    )
    .map((one) => one.script)

/** The scripts of `Promote a script` that match `query`: those that can be first, new ones first. */
export const pickable = (
  scripts: ReadonlyArray<ScriptChoice>,
  query: string,
): ReadonlyArray<ScriptChoice> => {
  const needle = foldText(query.trim())
  return scripts
    .filter(
      ({ script }) =>
        needle === "" ||
        foldText(`${script.name} ${literalOf(script.label)} ${script.description}`).includes(
          needle,
        ),
    )
    .toSorted(
      (a, b) =>
        Number(a.blockers.length > 0) - Number(b.blockers.length > 0) ||
        Number(a.promotedAs.length > 0) - Number(b.promotedAs.length > 0) ||
        a.script.name.localeCompare(b.script.name),
    )
}

/** An action that names a tool. */
export interface ToolUser {
  readonly subject: Subject
  readonly label: Text
}

const TOOL_PREFIX = "mcp-tools."

/** The actions that name each tool, by the tool's name. */
export const usersOf = (
  launchables: ReadonlyArray<ToolUser & { readonly tools?: ReadonlyArray<string> | undefined }>,
): ReadonlyMap<string, ReadonlyArray<ToolUser>> => {
  const found = new Map<string, Array<ToolUser>>()
  for (const { subject, label, tools } of launchables) {
    for (const id of new Set(tools ?? [])) {
      if (!id.startsWith(TOOL_PREFIX)) continue
      const name = id.slice(TOOL_PREFIX.length)
      found.set(name, [...(found.get(name) ?? []), { subject, label }])
    }
  }
  return found
}

/** A call of a tool: the run it is, and the session that made it. */
export interface ToolCall {
  readonly run: RunSummary
  readonly session: string
}

/** The calls among `runs`, by the tool's name, in the order of `runs`. */
export const callsOf = (
  runs: ReadonlyArray<RunSummary>,
): ReadonlyMap<string, ReadonlyArray<ToolCall>> => {
  const found = new Map<string, Array<ToolCall>>()
  for (const run of runs) {
    const by = run.launchedBy
    if (by._tag !== "Session" || by.tool === undefined || !by.tool.startsWith(TOOL_PREFIX)) continue
    const name = by.tool.slice(TOOL_PREFIX.length)
    found.set(name, [...(found.get(name) ?? []), { run, session: by.session }])
  }
  return found
}

/** A field type in a few characters, as someone who reads JSON says it. */
export const typeLabelOf = (type: FieldType): string => {
  if (typeof type === "string") return type
  if (isListType(type)) {
    return `${isRecordType(type.list) ? "object" : typeLabelOf(type.list)}[]`
  }
  if (isRecordType(type)) return "object"
  return "choice" in type ? type.choice.map((one) => JSON.stringify(one)).join(" | ") : type.target
}
