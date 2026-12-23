import { defineStore, ref } from "@daive/sdk/plugin"
import { GitHubMessages } from "../messages.ts"

/**
 * What the plugin keeps of GitHub, in the core's store: repositories, people, pull requests with
 * what they own (their threads, their checks), and issues. A row holds what its page shows
 * (`domain/rows.ts`); the fields declared here are only those the store reads. Every id is GitHub's
 * global one, also the target's and the event's.
 *
 * Its data sources:
 * - `synced`, one instance (`SYNCED_KEY`): the open pull requests the searches of the settings
 *   bring. The views I make read nothing of their own: they filter these rows.
 * - `issues`, one instance: the open issues of theirs.
 * - `opened`, one instance per pull request or issue opened by its reference and not copied, by its
 *   reference: closed once a copy holds it, or once its page has not been read for a day.
 */
export const GITHUB_STORE = defineStore({
  version: 1,
  kinds: {
    repository: { id: "string", fields: { path: "string" }, indexes: ["path"] },
    /** Its id is the login. */
    user: { id: "string", fields: { name: "string" } },
    pull_request: {
      id: "string",
      fields: {
        repository: ref("repository"),
        number: "number",
        reference: "string",
        author: ref("user"),
        state: "string",
        draft: "boolean",
        labels: "string[]",
        updatedAt: "string",
      },
      indexes: ["repository", "reference", "author"],
      lazy: ["commits"],
    },
    thread: {
      id: "string",
      fields: { pullRequest: ref("pull_request", { owner: true }), resolved: "boolean" },
    },
    /** The checks of a pull request's last commit: its id is the pull request's. */
    checks: {
      id: "string",
      fields: { pullRequest: ref("pull_request", { owner: true }), status: "string" },
    },
    issue: {
      id: "string",
      fields: {
        repository: ref("repository"),
        number: "number",
        reference: "string",
        author: ref("user"),
        state: "string",
        assignees: "string[]",
        labels: "string[]",
        updatedAt: "string",
      },
      indexes: ["repository", "reference"],
      lazy: ["comments"],
    },
  },
  sources: {
    synced: {
      label: GitHubMessages.text("source.synced"),
      kinds: ["pull_request", "repository", "user"],
    },
    issues: {
      label: GitHubMessages.text("source.issues"),
      kinds: ["issue", "repository", "user"],
    },
    opened: {
      label: GitHubMessages.text("source.opened"),
      kinds: ["pull_request", "issue", "repository", "user"],
    },
  },
})

/** The one instance of the sources `synced` and `issues`. */
export const SYNCED_KEY = "all"
