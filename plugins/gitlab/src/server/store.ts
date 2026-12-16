import { defineStore, ref } from "@daive/sdk/server"
import { GitLabMessages } from "../messages.ts"

/**
 * What the plugin keeps of GitLab, in the core's store: projects, people, merge requests, and
 * what a merge request owns (its discussions, notes inside, and its head pipeline). A merge
 * request's row holds what the page shows of it (`domain/rows.ts`); the fields declared here are
 * only those the store reads.
 *
 * Its data sources:
 * - `mine`, one instance (`MINE_KEY`): my open merge requests and those I review.
 * - `view`, one instance per view I made, by its id: the open merge requests its filter keeps.
 * - `opened`, one instance per merge request opened by its reference and in no list, by its
 *   reference: closed once a list holds it, or once its page has not been read for a day.
 */
export const GITLAB_STORE = defineStore({
  version: 1,
  kinds: {
    project: { id: "number", fields: { path: "string" }, indexes: ["path"] },
    /** Its id is the username. */
    user: { id: "string", fields: { name: "string" } },
    /** Its id is GitLab's global id. */
    merge_request: {
      id: "string",
      fields: {
        project: ref("project"),
        iid: "number",
        reference: "string",
        author: ref("user"),
        state: "string",
        draft: "boolean",
        labels: "string[]",
        updatedAt: "string",
      },
      indexes: ["project", "reference", "author"],
      lazy: ["commits"],
    },
    discussion: {
      id: "string",
      fields: { mergeRequest: ref("merge_request", { owner: true }), resolved: "boolean" },
    },
    /**
     * A merge request's head pipeline. Its id is `<merge request id>:<pipeline id>`: a pipeline two
     * merge requests share is a row of each.
     */
    pipeline: {
      id: "string",
      fields: { mergeRequest: ref("merge_request", { owner: true }), status: "string" },
      lazy: ["jobs"],
    },
  },
  sources: {
    mine: {
      label: GitLabMessages.text("source.mine"),
      kinds: ["merge_request", "project", "user"],
    },
    view: {
      label: GitLabMessages.text("source.view"),
      kinds: ["merge_request", "project", "user"],
    },
    opened: {
      label: GitLabMessages.text("source.opened"),
      kinds: ["merge_request", "project", "user"],
    },
  },
})

/** The one instance of the source `mine`. */
export const MINE_KEY = "me"
