import { setting } from "@daive/sdk/plugin"
import { NotionMessages as M } from "../messages.ts"

/** Where the real Notion answers; the sandbox points the plugin at its fake instead. */
export const NOTION_URL = "https://api.notion.com"

/**
 * Settings › Plugins › Notion; `settings.read(NotionPlugin.settings)` gives them typed, defaults
 * filled, bounds kept. The token goes to the vault. `allowWrites` holds every write but my own
 * notes, which only need a notes database (`Follow`).
 */
export const SETTINGS = {
  token: setting.secret({
    sentTo: "url",
    label: M.text("settings.token"),
    help: M.text("settings.token.help"),
    required: true,
  }),
  pollEverySeconds: setting.number({
    label: M.text("settings.pollEverySeconds"),
    help: M.text("settings.pollEverySeconds.help"),
    unit: M.text("settings.pollEverySeconds.unit"),
    default: 60,
    min: 30,
    max: 3600,
    step: 1,
  }),
  allowWrites: setting.toggle({
    label: M.text("settings.allowWrites"),
    help: M.text("settings.allowWrites.help"),
    default: false,
    permission: true,
    section: M.text("settings.writes"),
  }),
  url: setting.url({
    label: M.text("settings.url"),
    help: M.text("settings.url.help"),
    default: NOTION_URL,
  }),
}
