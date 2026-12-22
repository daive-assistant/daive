import type { MyScript } from "@daive/plugin-scripts/shared"
import { fingerprint, issueOf } from "@daive/sdk/contracts"
import type { AuthoredFolder } from "@daive/sdk/server"
import { ToolsMessages } from "../../messages.ts"
import { type AcceptedFile, type Sight, sightOf, standingOf } from "../../shared/accepted.ts"
import { scriptIssues, toolIssues } from "../../shared/issues.ts"
import { parametersOf } from "../../shared/modelView.ts"
import type { ScriptChoice, ToolEntry } from "../../shared/rpcs.ts"
import type { ToolDocument } from "../../shared/tool.ts"

/** One word for what I accept: the sight of a tool. */
export const sightKey = ({ definition, parameters }: Sight): string =>
  fingerprint([definition, parameters])

/** The tool `name` that says `document`, with what `script` makes of it now. Pure. */
export const entryOf = (
  file: {
    readonly id: string
    readonly file: string
    readonly value: ToolDocument
    readonly digest: string
  },
  script: MyScript | null,
  accepted: AcceptedFile,
): ToolEntry => {
  const parameters = script === null ? [] : parametersOf(script, file.value.parameters)
  const sight = sightOf(file.value, parameters)
  const known = Object.hasOwn(accepted.tools, file.id) ? accepted.tools[file.id] : undefined
  return {
    name: file.id,
    file: file.file,
    document: file.value,
    digest: file.digest,
    script,
    parameters,
    issues: toolIssues(file.id, file.value, script),
    // Without its script, nothing is known of its parameters: only its definition is compared.
    standing: standingOf(known, sight, script === null || script.approved),
    sight: sightKey(sight),
  }
}

/** Every tool, by name; a file that does not read says why. Pure. */
export const entriesOf = (
  folder: AuthoredFolder<ToolDocument>,
  scripts: ReadonlyArray<MyScript>,
  accepted: AcceptedFile,
): ReadonlyArray<ToolEntry> => {
  const byName = new Map(scripts.map((script) => [script.name, script]))
  return [
    ...folder.files.map((file) => entryOf(file, byName.get(file.value.script) ?? null, accepted)),
    ...folder.unreadable.map(
      (file): ToolEntry => ({
        name: file.id,
        file: file.file,
        document: null,
        digest: "",
        script: null,
        parameters: [],
        issues: [issueOf(ToolsMessages.text("issue.unreadable", { reason: file.reason }))],
        standing: "accepted",
        sight: "",
      }),
    ),
  ].toSorted((a, b) => a.name.localeCompare(b.name))
}

/** My scripts, with what keeps each from being promoted and the tools that run it. Pure. */
export const choicesOf = (
  scripts: ReadonlyArray<MyScript>,
  tools: ReadonlyArray<ToolEntry>,
): ReadonlyArray<ScriptChoice> =>
  scripts.map((script) => ({
    script,
    blockers: scriptIssues(script.name, script),
    promotedAs: tools.flatMap((one) => (one.document?.script === script.name ? [one.name] : [])),
  }))
