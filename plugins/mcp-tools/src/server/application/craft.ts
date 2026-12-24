import { Refused } from "@daive/sdk/contracts"
import { Crafts, problemsForModel } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { ToolsMessages } from "../../messages.ts"
import { ToolsPlugin } from "../../shared/plugin.ts"
import { TOOL_LIMITS } from "../../shared/tool.ts"
import { Tools } from "./Tools.ts"

const REFERENCE = `A tool gives Claude, in its sessions, one of the person's scripts to call: Claude reads what it does and its parameters, calls it, and gets the script's outputs. Make the script first: its inputs are the tool's parameters.

The file (version 1), named after the tool: a letter, then lower case letters, digits and _, 40 at most (e.g. "ask_for_review").
- version: 1.
- script: the name of the script it runs.
- label: what the person reads of it, ${TOOL_LIMITS.labelChars} characters at most.
- description: what Claude reads to decide when to call it, in English: what it does, when to use it, what it gives back.
- parameters: optional, { "<input of the script>": "<what Claude reads of it, in English>" }; without one, the script's own words.
- writes: false when it changes nothing outside; left out, it does, and every call asks the person.
- outside: true when what it gives back was written by people outside the team (a public issue, a web page).
- confirm: true to ask the person at every call, whatever it does.
- everywhere: true to give it to every session; left out, only to the agents that name it in their tools, as "${ToolsPlugin.id}.<name>".
- timeout: seconds a call may take, ${TOOL_LIMITS.defaultTimeoutSeconds} without it, ${TOOL_LIMITS.maxTimeoutSeconds} at most.
- group: optional, the group it is listed under.

Example: { "version": 1, "script": "open-requests", "label": "Count my open requests", "description": "Counts the open merge requests of the person. Use it when they ask how much waits for review.", "writes": false, "everywhere": true }`

/** My MCP tools, given to Dave. No session is given one before I accept it on this machine. */
export const ToolCraft = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools
    yield* (yield* Crafts).register({
      name: "tool",
      description:
        "A script of the person given to Claude as a tool it can call by itself in a session.",
      folder: tools.folder,
      files: "<name>.json",
      reference: Effect.succeed(REFERENCE),
      list: Effect.map(tools.now, (now) =>
        now.tools.map(({ name, document, issues, standing }) => ({
          name,
          label: document?.label.trim() || name,
          ...(document === null ? {} : { description: document.description }),
          problems: problemsForModel(issues),
          ...(standing === "accepted"
            ? {}
            : { waits: "The person accepts it on its page: until then no session is given it." }),
          route: `/p/${ToolsPlugin.id}/t/${encodeURIComponent(name)}`,
        })),
      ),
      remove: (name) =>
        Effect.gen(function* () {
          const found = (yield* tools.now).tools.find((one) => one.name === name)
          if (found === undefined) {
            return yield* new Refused({ message: ToolsMessages.text("refused.unknown", { name }) })
          }
          yield* tools.remove(name, found.digest)
        }),
    })
  }),
)
