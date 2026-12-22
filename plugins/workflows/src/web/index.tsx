import { defineWebPlugin } from "@daive/sdk/web"
import { Workflow } from "lucide-react"
import { WorkflowsMessages } from "../messages.ts"
import { WorkflowsPlugin } from "../shared/plugin.ts"
import { RunPanel } from "./components/RunPanel.tsx"
import { ThenButton } from "./components/ThenDialog.tsx"
import { EditorPage } from "./pages/EditorPage.tsx"
import { WorkflowsPage } from "./pages/WorkflowsPage.tsx"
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
    // « New », a workflow and a draft: one frame, the same component, the editor staying open as
    // its address changes once my first change made the draft.
    ...["/new", "/w/:name", "/b/:id"].map((path) => ({
      path,
      component: EditorPage,
      // The editor says its own, whatever the address: this one is there while it loads.
      title: WorkflowsMessages.text("page.title"),
      frame: "draft",
      layout: "fill" as const,
    })),
  ],
  // `Then` on every finished run: its header and its tile.
  runActions: [{ id: "workflows.then", component: ThenButton }],
  navigation: [{ label: WorkflowsMessages.text("nav"), icon: Workflow, order: 35 }],
})
