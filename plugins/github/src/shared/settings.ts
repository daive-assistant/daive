import { setting } from "@daive/sdk/plugin"
import { GitHubMessages as M } from "../messages.ts"

const pullRequests = M.text("settings.pullRequests")

/** Where GitHub itself is: what the setting `url` says unless I say otherwise. */
export const GITHUB_URL = "https://github.com"

/**
 * The searches whose pull requests are copied unless I say otherwise: mine, those assigned to me,
 * and those I review. GitHub drops me from `review-requested` as soon as I reviewed: `reviewed-by`
 * keeps the pull request I follow.
 */
export const DEFAULT_SYNC_QUERIES: ReadonlyArray<string> = [
  "author:@me",
  "assignee:@me",
  "review-requested:@me",
  "reviewed-by:@me",
]

/** The searches whose issues are copied unless I say otherwise. */
export const DEFAULT_ISSUE_QUERIES: ReadonlyArray<string> = ["assignee:@me"]

/**
 * Settings › Plugins › GitHub; `settings.read(GitHubPlugin.settings)` gives them typed, defaults
 * filled, bounds kept. `syncQueries` and `issueQueries` are searches as I write them on GitHub,
 * each asked once; none copies nothing. The token goes to the API's address, which for github.com
 * is not the site's: the vault asks me to accept the one a server of its own has.
 * `allowWrites`: whether Daive may write on GitHub, each write of Claude or a script still
 * confirmed by me; off unless I turn it on, or the project fixes it.
 */
export const SETTINGS = {
  url: setting.url({
    label: M.text("settings.url"),
    help: M.text("settings.url.help"),
    default: GITHUB_URL,
    placeholder: GITHUB_URL,
  }),
  token: setting.secret({
    label: M.text("settings.token"),
    help: M.text("settings.token.help"),
    required: true,
    sentTo: "https://api.github.com",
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
    placeholder: "repo:acme/api label:backend",
    default: DEFAULT_SYNC_QUERIES,
    section: pullRequests,
  }),
  serviceAccounts: setting.list({
    label: M.text("settings.serviceAccounts"),
    help: M.text("settings.serviceAccounts.help"),
    default: [],
    section: pullRequests,
  }),
  issueQueries: setting.list({
    label: M.text("settings.issueQueries"),
    help: M.text("settings.issueQueries.help"),
    placeholder: "org:acme label:bug",
    default: DEFAULT_ISSUE_QUERIES,
    section: M.text("settings.issues"),
  }),
  allowWrites: setting.toggle({
    label: M.text("settings.allowWrites"),
    help: M.text("settings.allowWrites.help"),
    default: false,
    permission: true,
    section: M.text("settings.writes"),
  }),
}
