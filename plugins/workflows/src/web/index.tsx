import { defineWebPlugin } from "@daive/sdk/web"
import { Workflow } from "lucide-react"
import { WorkflowsMessages } from "../messages.ts"
import { WorkflowsPlugin } from "../shared/plugin.ts"
import { RunPanel } from "./components/RunPanel.tsx"
import { WorkflowPage, WorkflowsPage } from "./pages/WorkflowsPage.tsx"

export default defineWebPlugin(WorkflowsPlugin, {
  actionLooks: {
    workflow: { icon: Workflow, tint: "sky", RunPanel, runPage: { panelFirst: true } },
  },
  pages: [
    { path: "/", component: WorkflowsPage, title: WorkflowsMessages.text("page.title") },
    { path: "/w/:name", component: WorkflowPage, title: WorkflowsMessages.text("page.title") },
  ],
  navigation: [{ label: WorkflowsMessages.text("nav"), icon: Workflow, order: 35 }],
})
