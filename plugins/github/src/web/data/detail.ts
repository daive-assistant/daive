import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { PLUGIN_ID } from "../../shared/model.ts"
import { parseReference } from "../../shared/reference.ts"
import { readSignalOf } from "../model/detail.ts"
import { GitHubClient } from "./github.ts"

/**
 * What the page of a pull request or an issue reads: it as Daive holds it (read again each time
 * one of the plugin's data sources ends a read), and the same read from GitHub when I ask. Each
 * atom is keyed by the reference (`acme/api#42`).
 */

/** The data sources of every plugin, as the core follows them. */
const sourcesAtom = watchAtom(DaiveClient, "WatchDataSources", undefined)

/** The latest read of one of the plugin's data sources: moves each time one ends a read. */
const readSignalAtom = Atom.map(sourcesAtom, (result) =>
  AsyncResult.isSuccess(result) ? readSignalOf(result.value, PLUGIN_ID) : null,
)

const refreshedOnRead = Atom.makeRefreshOnSignal(readSignalAtom)

/** What `reference` names; a reference the route did not give is never asked. */
const askOf = (reference: string) => parseReference(reference) ?? { repository: "", number: 0 }

/**
 * A pull request as Daive holds it, else read from GitHub now; the server then keeps it read
 * while its page asks for it. Read again from the store as the sources read.
 */
export const pullRequestAtom = Atom.family((reference: string) =>
  refreshedOnRead(GitHubClient.query("ListPullRequest", askOf(reference))),
)

/** A pull request read from GitHub now, whatever Daive holds: the page's Refresh. */
export const freshPullRequestAtom = Atom.family((_reference: string) =>
  GitHubClient.mutation("ListPullRequest"),
)

/** The commits of a pull request, newest first. */
export const commitsAtom = Atom.family((reference: string) =>
  refreshedOnRead(GitHubClient.query("ListPullRequestCommits", askOf(reference))),
)

/** An issue and its last comments, as a pull request. */
export const issueAtom = Atom.family((reference: string) =>
  refreshedOnRead(GitHubClient.query("ListIssue", askOf(reference))),
)

export const freshIssueAtom = Atom.family((_reference: string) =>
  GitHubClient.mutation("ListIssue"),
)

/** Whether a reference is a pull request or an issue. */
export const foundAtom = Atom.family((reference: string) =>
  GitHubClient.query("ListReference", askOf(reference)),
)

/** Closes an issue or opens it again; posts what I typed on it. Both answer the issue as it is. */
export const setIssueStateAtom = GitHubClient.mutation("SetIssueState")
export const addIssueCommentAtom = GitHubClient.mutation("AddIssueComment")
