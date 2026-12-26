import { setting } from "@daive/sdk/plugin"
import { SlackMessages as M } from "../messages.ts"

/** Where the real Slack answers; the sandbox points the plugin at its fake instead. */
export const SLACK_URL = "https://slack.com/api"

/**
 * Settings › Plugins › Slack; `settings.read(SlackPlugin.settings)` gives them typed. Both tokens
 * live in the vault, which sends them to the origins I accepted: `url` needs no guard here.
 */
export const SETTINGS = {
  userToken: setting.secret({
    sentTo: "url",
    label: M.text("settings.userToken"),
    help: M.text("settings.userToken.help"),
    required: true,
  }),
  appToken: setting.secret({
    sentTo: "url",
    label: M.text("settings.appToken"),
    help: M.text("settings.appToken.help"),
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
    default: SLACK_URL,
  }),
}
