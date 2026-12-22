import type { ToolRef } from "@daive/sdk/plugin"
import { conversation, defineSandboxPlugin, type SeedContext, step } from "@daive/sdk/sandbox"
import { Clock, Effect, FileSystem, Path } from "effect"
import { ACCEPTED_FILE, ACCEPTED_VERSION, type Acceptance, sightOf } from "../shared/accepted.ts"
import { ToolsPlugin } from "../shared/plugin.ts"
import { TOOL_VERSION, type ToolDocument } from "../shared/tool.ts"

/** The scripts are those Scripts seeds in the same sandbox: they are named here as text. */

/** « List the kinds of targets »: it only reads, and every session has it. */
export const LIST_TARGETS = "list_targets"
/** « Ready for review »: it writes on GitLab, so every call asks me. */
export const READY_FOR_REVIEW = "ready_for_review"
/** « Summarize »: as a `git pull` would bring it, I never accepted it here. */
export const SUMMARIZE = "summarize"

const TOOLS: Readonly<Record<string, ToolDocument>> = {
  [LIST_TARGETS]: {
    version: TOOL_VERSION,
    script: "list-targets",
    label: "List the kinds of targets",
    description:
      "List the kinds of things Daive can work on here (merge requests, issues, workspaces). Call it when the person asks what Daive knows, or before naming a target you are not sure of.",
    writes: false,
    everywhere: true,
    group: "Daive",
  },
  [READY_FOR_REVIEW]: {
    version: TOOL_VERSION,
    script: "ready-for-review",
    label: "Ask for a review",
    description:
      "Put a merge request in review: adds the review label and says in a comment which others wait for one. Call it once the person says the merge request is ready.",
    parameters: {
      reviewer:
        "The GitLab user name of a reviewer to add. Leave it out unless the person named one.",
    },
    writes: true,
    everywhere: true,
    group: "Review",
  },
  [SUMMARIZE]: {
    version: TOOL_VERSION,
    script: "summarize",
    label: "Summarize a merge request",
    description:
      "Get a two-sentence summary of a merge request, for its reviewer. Call it before reading the whole diff.",
    writes: false,
    outside: true,
    everywhere: true,
    group: "Review",
  },
}

/** Those I accepted on this machine. */
const ACCEPTED: ReadonlyArray<string> = [LIST_TARGETS, READY_FOR_REVIEW]

/**
 * Writes the tools as the project would hold them, and which I accepted: that file first, as the
 * plugin reads it with the first tool it sees. Their scripts are approved by Scripts' own seed, so
 * their inputs need no fingerprint here.
 */
const writeTools = (seed: SeedContext<typeof ToolsPlugin>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const at = yield* Clock.currentTimeMillis
    const tools = Object.fromEntries(
      Object.entries(TOOLS).flatMap(
        ([name, document]): ReadonlyArray<[string, Acceptance]> =>
          ACCEPTED.includes(name) ? [[name, { ...sightOf(document, []), at }]] : [],
      ),
    )
    yield* fs.makeDirectory(seed.dataDirectory, { recursive: true })
    yield* fs.writeFileString(
      path.join(seed.dataDirectory, ACCEPTED_FILE),
      `${JSON.stringify({ version: ACCEPTED_VERSION, tools }, null, 2)}\n`,
      { mode: 0o600 },
    )
    yield* fs.makeDirectory(seed.authoredDirectory, { recursive: true })
    for (const [name, document] of Object.entries(TOOLS)) {
      yield* fs.writeFileString(
        path.join(seed.authoredDirectory, `${name}.json`),
        `${JSON.stringify(document, null, 2)}\n`,
      )
    }
  })

/** The tool `name` as a session has it: made from a file, no handle declares it. */
const toolRef = <Input>(name: string): ToolRef<Input> => ({
  _tag: "ToolRef",
  fullName: `mcp_tools_${name}`,
})

/** The merge request the sandbox's conversations work on. */
export const MERGE_REQUEST = "team/api!42"

/**
 * MCP Tools in the sandbox: `ready` promotes three of Scripts' scripts, two that every session has
 * and one I never accepted. Claude calls the first in `/conversation what-can-daive-do`, without a
 * card, and the second in `/conversation ask-for-review`, after my yes. `empty` writes nothing.
 */
export default defineSandboxPlugin(ToolsPlugin, {
  seed: (seed) => (seed.profile === "ready" ? writeTools(seed) : Effect.void),
  conversations: [
    conversation("what-can-daive-do", {
      turns: [
        [
          step.say("Let me look at what Daive knows here."),
          step.callDaive(toolRef<Record<string, never>>(LIST_TARGETS), {}),
          step.say("Daive can work on these kinds of things here."),
        ],
      ],
    }),
    conversation("ask-for-review", {
      turns: [
        [
          step.say(`I'll put ${MERGE_REQUEST} in review.`),
          step.callDaive(toolRef<{ readonly target: string }>(READY_FOR_REVIEW), {
            target: MERGE_REQUEST,
          }),
          step.say("It is in review."),
        ],
      ],
    }),
  ],
})
