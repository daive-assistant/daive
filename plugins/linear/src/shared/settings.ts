import { setting } from "@daive/sdk/plugin"
import { LinearMessages as M } from "../messages.ts"

/** Where the real Linear answers; the sandbox points the plugin at its fake instead. */
export const LINEAR_URL = "https://api.linear.app/graphql"

/**
 * Settings › Plugins › Linear; `settings.read(LinearPlugin.settings)` gives them typed, defaults
 * filled, bounds kept. The key goes to the vault. `teams` empty: the teams I am a member of.
 */
export const SETTINGS = {
  apiKey: setting.secret({
    sentTo: "url",
    label: M.text("settings.apiKey"),
    help: M.text("settings.apiKey.help"),
    required: true,
  }),
  teams: setting.list({
    label: M.text("settings.teams"),
    help: M.text("settings.teams.help"),
    placeholder: "ENG",
    default: [],
  }),
  outsideTeams: setting.list({
    label: M.text("settings.outsideTeams"),
    help: M.text("settings.outsideTeams.help"),
    placeholder: "SUP",
    default: [],
  }),
  pollEverySeconds: setting.number({
    label: M.text("settings.pollEverySeconds"),
    help: M.text("settings.pollEverySeconds.help"),
    unit: M.text("settings.pollEverySeconds.unit"),
    default: 60,
    min: 15,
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
    default: LINEAR_URL,
  }),
}
