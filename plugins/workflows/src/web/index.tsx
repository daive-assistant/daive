import { defineWebPlugin } from "@daive/sdk/web"
import { Workflow } from "lucide-react"
import { WorkflowsMessages } from "../messages.ts"
import { WorkflowsPlugin } from "../shared/plugin.ts"
import { RunPanel } from "./components/RunPanel.tsx"
import { ThenButton } from "./components/ThenDialog.tsx"
import { BenchPage } from "./pages/BenchPage.tsx"
import { WorkflowPage, WorkflowsPage } from "./pages/WorkflowsPage.tsx"
import { newRoute } from "./routes.ts"

export default defineWebPlugin(WorkflowsPlugin, {
  actionLooks: {
    workflow: {
      icon: Workflow,
      tint: "sky",
      RunPanel,
      runPage: { panelFirst: true },
      create: { label: WorkflowsMessages.text("page.new"), path: newRoute() },
    },
  },
  pages: [
    { path: "/", component: WorkflowsPage, title: WorkflowsMessages.text("page.title") },
    // « New » and a draft's own address: one frame, the same component, the bench staying open
    // as its address changes once my first change made the draft.
    {
      path: "/new",
      component: BenchPage,
      title: WorkflowsMessages.text("page.new"),
      frame: "draft",
    },
    {
      path: "/b/:id",
      component: BenchPage,
      title: WorkflowsMessages.text("page.new"),
      frame: "draft",
    },
    { path: "/w/:name", component: WorkflowPage, title: WorkflowsMessages.text("page.title") },
  ],
  // `Then` on every finished run: its header and its tile.
  runActions: [{ id: "workflows.then", component: ThenButton }],
  navigation: [{ label: WorkflowsMessages.text("nav"), icon: Workflow, order: 35 }],
})
