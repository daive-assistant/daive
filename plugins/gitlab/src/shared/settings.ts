import { setting } from "@daive/sdk/plugin"
import { GitLabMessages as M } from "../messages.ts"
import { DEFAULT_SYNC_QUERIES, MERGE_REQUEST_FILTER } from "./filter.ts"

const stages = M.text("settings.stages")

/**
 * Settings › Plugins › GitLab; `settings.read(GitLabPlugin.settings)` gives them typed, defaults
 * filled, bounds kept. `url` is `null` until an http(s) address is set. `syncQueries` are the
 * filters (as text, `filter.ts`) whose merge requests are synced, each once; none syncs nothing.
 * `allowWrites`: whether Daive may write on GitLab, each write still confirmed by me; off unless
 * I turn it on, or the project fixes it.
 */
export const SETTINGS = {
  url: setting.url({
    label: M.text("settings.url"),
    help: M.text("settings.url.help"),
    required: true,
    placeholder: "https://gitlab.example.com",
  }),
  token: setting.secret({
    label: M.text("settings.token"),
    help: M.text("settings.token.help"),
    required: true,
    sentTo: "url",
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
  syncQueries: setting.list({
    label: M.text("settings.syncQueries"),
    help: M.text("settings.syncQueries.help"),
    placeholder: "project:team/api AND label:backend",
    default: DEFAULT_SYNC_QUERIES,
    grammar: MERGE_REQUEST_FILTER,
  }),
  readyLabel: setting.text({
    label: M.text("settings.readyLabel"),
    help: M.text("settings.readyLabel.help"),
    default: "RFR",
    section: stages,
  }),
  serviceAccounts: setting.list({
    label: M.text("settings.serviceAccounts"),
    help: M.text("settings.serviceAccounts.help"),
    default: ["sa_"],
    section: stages,
  }),
  allowWrites: setting.toggle({
    label: M.text("settings.allowWrites"),
    help: M.text("settings.allowWrites.help"),
    default: false,
    permission: true,
    section: M.text("settings.writes"),
  }),
}
