import { daiveToolName, defineWebPlugin } from "@daive/sdk/web"
import { Globe } from "lucide-react"
import { BrowserMessages } from "../messages.ts"
import { Browser, PLUGIN_ID } from "../shared/index.ts"
import { BrowserSide } from "./components/BrowserSide.tsx"
import { elementRow, openRow, pressRow } from "./model/rows.ts"
import { BrowserPage } from "./pages/BrowserPage.tsx"

export default defineWebPlugin(Browser, {
  toolCards: {
    // The cards of these calls point at the page: they offer to open the panel.
    [daiveToolName(PLUGIN_ID, "open")]: { label: (use) => openRow(use.input) },
    [daiveToolName(PLUGIN_ID, "click")]: {
      side: "browser",
      label: (use) => elementRow("row.click", "tool.click")(use.input),
    },
    [daiveToolName(PLUGIN_ID, "fill")]: {
      side: "browser",
      label: (use) => elementRow("row.fill", "tool.fill")(use.input),
    },
    [daiveToolName(PLUGIN_ID, "choose")]: {
      side: "browser",
      label: (use) => elementRow("row.choose", "tool.choose")(use.input),
    },
    [daiveToolName(PLUGIN_ID, "press")]: {
      side: "browser",
      label: (use) => pressRow(use.input),
    },
  },
  pages: [
    {
      path: "/s/:session",
      component: BrowserPage,
      title: BrowserMessages.text("title"),
      layout: "fill",
    },
  ],
  sessionSides: [
    {
      id: PLUGIN_ID,
      title: BrowserMessages.text("title"),
      icon: Globe,
      openLabel: BrowserMessages.text("side.open"),
      closeLabel: BrowserMessages.text("side.close"),
      shortcut: ["alt+b"],
      closeShortcut: ["alt+shift+b"],
      width: 0.55,
      component: BrowserSide,
    },
  ],
})
