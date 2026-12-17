import { daiveToolName, defineWebPlugin, type MentionItem } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { Bot } from "lucide-react"
import { AgentMessages } from "../messages.ts"
import { ProposalCard } from "./components/ProposalCard.tsx"
import { agentsAtom, agentsBadgeAtom, PLUGIN_ID } from "./data/atoms.ts"
import { AGENT_KIND } from "./model/list.ts"
import { AGENT_PREFIX, agentsFor, launchTargetsOf } from "./model/mention.ts"
import { AgentDraftPage, AgentEditPage, AgentNewPage } from "./pages/AgentEditorPage.tsx"
import { AgentsPage } from "./pages/AgentsPage.tsx"
import { TemplatesPage } from "./pages/TemplatesPage.tsx"

/**
 * `@agent-<query>` in a session's composer: my agents that match; the one chosen leaves the
 * message and opens the launch dialog on what the session works on, its inputs asked there (read
 * from that target when the agent says where).
 */
const searchAgents = Atom.family((query: string) =>
  Atom.map(agentsAtom, (result) =>
    AsyncResult.map(result, (entries) =>
      agentsFor(entries, query).map(
        (entry): MentionItem => ({
          key: entry.name,
          title: entry.document.label.trim() === "" ? entry.name : entry.document.label,
          meta: entry.document.description,
          run: ({ host, targets }) =>
            host.launch({
              targets: launchTargetsOf(entry.document.bindings, targets ?? []),
              subject: { kind: AGENT_KIND, name: entry.name },
            }),
        }),
      ),
    ),
  ),
)

/*
 * The look of the action kind `agent` (`agentActionLook` of `components/LaunchReads.tsx`: its icon
 * and "What will run" in the launch dialog) is not registered yet: the architecture rules still
 * read every key of the action looks as a name under the plugin's id, and `agent` is the global
 * action kind this plugin registers, not `agents.<name>`.
 */
export default defineWebPlugin({
  toolCards: {
    [daiveToolName(PLUGIN_ID, "propose_agent")]: {
      card: ProposalCard,
      open: true,
      label: AgentMessages.text("tool.proposeAgent"),
    },
    [daiveToolName(PLUGIN_ID, "list_agents")]: { label: AgentMessages.text("tool.listAgents") },
    [daiveToolName(PLUGIN_ID, "read_agent")]: { label: AgentMessages.text("tool.readAgent") },
    [daiveToolName(PLUGIN_ID, "check_agent")]: { label: AgentMessages.text("tool.checkAgent") },
  },
  pages: [
    { path: "/", component: AgentsPage, title: AgentMessages.text("page.title") },
    {
      path: "/templates",
      component: TemplatesPage,
      title: AgentMessages.text("templates.title"),
    },
    { path: "/new", component: AgentNewPage, title: AgentMessages.text("editor.newTitle") },
    { path: "/d/:id", component: AgentDraftPage, title: AgentMessages.text("editor.newTitle") },
    { path: "/a/:name", component: AgentEditPage, title: AgentMessages.text("page.title") },
  ],
  navigation: [{ label: AgentMessages.text("nav"), icon: Bot, order: 30, badge: agentsBadgeAtom }],
  mentions: [
    {
      id: `${PLUGIN_ID}.agents`,
      prefix: AGENT_PREFIX,
      label: AgentMessages.text("mention.label"),
      icon: Bot,
      search: searchAgents,
    },
  ],
})
