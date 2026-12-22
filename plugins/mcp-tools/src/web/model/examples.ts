import type { ScriptFile } from "@daive/plugin-scripts/shared"
import { literal, type Text } from "@daive/sdk/contracts"
import { ToolsMessages } from "../../messages.ts"
import { TOOL_VERSION, type ToolDocument } from "../../shared/tool.ts"

/**
 * The tools `Start from an example` offers: each a script saved among mine, then its promotion. The
 * other plugins they use are named as text: this one depends on none of them.
 */
export interface ToolExample {
  /** The script's name, and the tool's with `_`. */
  readonly id: string
  readonly label: Text
  readonly description: Text
  /** The plugin its script calls: its id, and the name I know it by; `null`: none. */
  readonly needs: { readonly plugin: string; readonly name: string } | null
  readonly file: ScriptFile
  readonly code: string
  readonly tool: Omit<ToolDocument, "script">
}

const lines = (...all: ReadonlyArray<string>): string => `${all.join("\n")}\n`

/** Runs one of the commands its code allows, in the session's folder. */
export const RUN_COMMAND: ToolExample = {
  id: "run-command",
  label: ToolsMessages.text("example.run_command.label"),
  description: ToolsMessages.text("example.run_command.description"),
  needs: null,
  file: {
    version: 1,
    title: "Run a command",
    description: "Runs one of the commands I allow, and gives back its code and its output.",
    inputs: [
      {
        name: "command",
        type: { choice: ["test", "lint", "typecheck"] },
        label: literal("Command"),
        help: literal("Which of the allowed commands to run."),
      },
    ],
    outputs: [
      { name: "code", type: "number", label: literal("Code"), description: "0 when it succeeded." },
      {
        name: "output",
        type: "text",
        label: literal("Output"),
        description: "The end of what it printed.",
      },
    ],
    bindings: [],
    effects: "local",
  },
  code: lines(
    'import { exec } from "daive:core"',
    "",
    "/** The commands Claude may run, and nothing else: I change them here. */",
    "const COMMANDS: Record<string, [string, ...string[]]> = {",
    '  test: ["npm", "test"],',
    '  lint: ["npm", "run", "lint"],',
    '  typecheck: ["npm", "run", "typecheck"],',
    "}",
    "",
    "export default async function (input: { command: string }) {",
    "  const allowed = COMMANDS[input.command]",
    '  if (allowed === undefined) throw new Error(input.command + " is not one I allow.")',
    "  const [command, ...args] = allowed",
    "  const { code, stdout, stderr } = await exec(command, args)",
    "  return { code, output: (stdout + stderr).slice(-8000) }",
    "}",
  ),
  tool: {
    version: TOOL_VERSION,
    label: "Run a command",
    description:
      "Run the tests, the linter or the type checker of this repository, in the session's folder. Gives back the exit code and the end of the output. Call it after a change, before saying the work is done.",
    writes: false,
  },
}

/** Reads an issue as Daive's copy of Linear has it. */
export const READ_ISSUE: ToolExample = {
  id: "read-issue",
  label: ToolsMessages.text("example.read_issue.label"),
  description: ToolsMessages.text("example.read_issue.description"),
  needs: { plugin: "linear", name: "Linear" },
  file: {
    version: 1,
    title: "Read an issue",
    description: "Reads an issue of Linear from Daive's copy.",
    inputs: [],
    outputs: [
      {
        name: "title",
        type: "string",
        label: literal("Title"),
        description: "Its title.",
        trust: "team",
      },
      {
        name: "state",
        type: "string",
        label: literal("State"),
        description: "The name of its state.",
      },
      {
        name: "description",
        type: "markdown",
        label: literal("Description"),
        description: "Its description, as Markdown.",
        trust: "team",
      },
    ],
    bindings: [{ kind: "linear.issue" }],
    effects: "read",
  },
  code: lines(
    'import { target } from "daive:core"',
    'import { store } from "daive:linear"',
    "",
    "export default async function () {",
    '  if (target === null) throw new Error("Launch me on an issue.")',
    "  // What Daive keeps of Linear: no request leaves for it.",
    "  const row = await store.issue.get(target.id)",
    '  if (row === null) throw new Error("Daive keeps nothing of " + target.label + " yet.")',
    "  const issue = row.data.issue as {",
    "    title: string",
    "    description: string",
    "    state: { name: string }",
    "  }",
    "  return { title: issue.title, state: issue.state.name, description: issue.description }",
    "}",
  ),
  tool: {
    version: TOOL_VERSION,
    label: "Read an issue",
    description:
      "Read an issue of Linear: its title, its state and its description. Use it when the person names an issue by its key, before working on it.",
    writes: false,
  },
}

/** Posts one finding of a review on a merge request. */
export const SUBMIT_FINDING: ToolExample = {
  id: "submit-finding",
  label: ToolsMessages.text("example.submit_finding.label"),
  description: ToolsMessages.text("example.submit_finding.description"),
  needs: { plugin: "gitlab", name: "GitLab" },
  file: {
    version: 1,
    title: "Submit a finding",
    description: "Posts one finding of a review as a comment on a merge request.",
    inputs: [
      {
        name: "severity",
        type: { choice: ["blocking", "important", "minor"] },
        label: literal("Severity"),
        help: literal("How much it matters."),
      },
      {
        name: "finding",
        type: "markdown",
        label: literal("Finding"),
        help: literal("What is wrong, where, and what to do about it."),
      },
    ],
    outputs: [
      {
        name: "url",
        type: "url",
        label: literal("Comment"),
        description: "The link of the comment on GitLab.",
      },
    ],
    bindings: [{ kind: "gitlab.merge_request" }],
    effects: "external",
    writes: ["gitlab.post_comment"],
  },
  code: lines(
    'import { target } from "daive:core"',
    'import { postComment } from "daive:gitlab"',
    "",
    "export default async function (input: { severity: string; finding: string }) {",
    '  if (target === null) throw new Error("Launch me on a merge request.")',
    '  const body = "**" + input.severity + "** · " + input.finding',
    "  const { url } = await postComment(target, { body })",
    "  return { url }",
    "}",
  ),
  tool: {
    version: TOOL_VERSION,
    label: "Submit a finding",
    description:
      "Post one finding of a review as a comment on a merge request, after the person says yes. One call per finding, only for what you checked in the code. Gives back the link of the comment.",
    writes: true,
    group: "Review",
  },
}

export const EXAMPLES: ReadonlyArray<ToolExample> = [RUN_COMMAND, READ_ISSUE, SUBMIT_FINDING]

/** `id` itself, else `id-2`, `id-3`…: a script's name still free. Pure. */
export const freeScriptName = (id: string, taken: ReadonlySet<string>): string => {
  if (!taken.has(id)) return id
  let n = 2
  while (taken.has(`${id}-${n}`)) n += 1
  return `${id}-${n}`
}
