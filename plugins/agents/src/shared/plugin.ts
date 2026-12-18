import { definePlugin, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { AgentDocument } from "./document.ts"
import { AgentRpcs } from "./rpcs.ts"

/**
 * The agents plugin, declared once: its RPCs, which every side and the tests take by reference,
 * and the tools of its Author (`AgentsPlugin.tools.list_agents`), which only the sessions that
 * name them get.
 */
export const AgentsPlugin = definePlugin("agents", {
  rpcs: AgentRpcs,
  tools: {
    list_agents: tool({
      description:
        "Lists the agents of Daive: for each, its name (key), label, description, the kinds of target it is offered on, and whether its file has problems.",
      parameters: Schema.Struct({}),
    }),
    read_agent: tool({
      description:
        "Reads the document of the agent `name` of Daive, as JSON: read it before proposing a change to it.",
      parameters: Schema.Struct({
        name: Schema.String.annotate({ description: "The agent's key, e.g. fix-ci." }),
      }),
    }),
    check_agent: tool({
      description:
        "Checks the agent file you write: returns its name (file: the draft's agent.json, or <name>.json of the agent you change, as it is named now, after a rename too) and the problems Daive sees in it, by field (at: the field's path), its own and what this Daive lacks for it (a kind of target, an operation). None means it is ready to be saved.",
      parameters: Schema.Struct({}),
    }),
    propose_agent: tool({
      description:
        "Proposes an agent to the person: a new one, or a change of the agent `previous`. It saves nothing; the person sees it and saves it or opens it in the editor. Returns the problems of the document (a kind of target or an operation this Daive lacks among them), to fix and propose again; none means it is ready.",
      parameters: Schema.Struct({
        previous: Schema.NullOr(Schema.String).annotate({
          description: "The key of the agent it changes, or null for a new agent.",
        }),
        document: AgentDocument,
        why: Schema.String.annotate({
          description: "One or two sentences for the person: what it does, or what changed.",
        }),
      }),
    }),
  },
})
