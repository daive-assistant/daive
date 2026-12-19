import { daiveToolName, defineWebPlugin } from "@daive/sdk/web"
import { Bot } from "lucide-react"
import { AgentMessages } from "../messages.ts"
import { AgentsPlugin } from "../shared/plugin.ts"
import { agentActionLook } from "./components/LaunchReads.tsx"
import { ProposalCard } from "./components/ProposalCard.tsx"
import { agentsBadgeAtom, PLUGIN_ID } from "./data/atoms.ts"
import { AgentDraftPage, AgentEditPage } from "./pages/AgentEditorPage.tsx"
import { AgentsPage } from "./pages/AgentsPage.tsx"
import { TemplatesPage } from "./pages/TemplatesPage.tsx"
import { newRoute } from "./routes.ts"

export default defineWebPlugin(AgentsPlugin, {
  // The composer's empty `@run-` list offers "New agent", until my agents leave it (26).
  actionLooks: {
    agent: {
      ...agentActionLook,
      create: { label: AgentMessages.text("page.new"), path: newRoute() },
    },
  },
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
    // One page: a new agent's editor stays as it is when its draft is made and gets its address.
    {
      path: "/new",
      component: AgentDraftPage,
      title: AgentMessages.text("editor.newTitle"),
      frame: "draft",
    },
    {
      path: "/d/:id",
      component: AgentDraftPage,
      title: AgentMessages.text("editor.newTitle"),
      frame: "draft",
    },
    { path: "/a/:name", component: AgentEditPage, title: AgentMessages.text("page.title") },
  ],
  navigation: [{ label: AgentMessages.text("nav"), icon: Bot, order: 30, badge: agentsBadgeAtom }],
})
