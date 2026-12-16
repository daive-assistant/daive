import { DaiveClient, pluginClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { GitLabRpcs } from "../../shared/index.ts"
import { PLUGIN_ID } from "../../shared/model.ts"
import { parseReference } from "../../shared/reference.ts"
import { readSignalOf } from "../model/detail.ts"

/**
 * What the page of a merge request reads: the merge request as Daive holds it (read again each
 * time one of the plugin's data sources ends a read), the same read from GitLab when I ask, its
 * pipeline and its commits. Each atom is keyed by the reference (`team/api!42`).
 */

/** The client of the plugin's RPCs, on its own WebSocket. */
export const DetailClient = pluginClient(PLUGIN_ID, GitLabRpcs)

/** The data sources of every plugin, as the core follows them. */
const sourcesAtom = watchAtom(DaiveClient, "WatchDataSources", undefined)

/** The latest read of one of the plugin's data sources: moves each time one ends a read. */
export const readSignalAtom = Atom.map(sourcesAtom, (result) =>
  AsyncResult.isSuccess(result) ? readSignalOf(result.value, PLUGIN_ID) : null,
)

const refreshedOnRead = Atom.makeRefreshOnSignal(readSignalAtom)

/** The project and number of `reference`; a reference the route did not give is never asked. */
const askOf = (reference: string) => parseReference(reference) ?? { project: "", iid: 0 }

/**
 * A merge request as Daive holds it, else read from GitLab now; the server then keeps it read
 * while its page asks for it. Read again from the store as the sources read.
 */
export const detailAtom = Atom.family((reference: string) =>
  refreshedOnRead(DetailClient.query("ListMergeRequest", askOf(reference))),
)

/**
 * A merge request read from GitLab now, whatever Daive holds: the page's Refresh. Call it with
 * `{ payload: { project, iid, fresh: true } }`.
 */
export const freshDetailAtom = Atom.family((_reference: string) =>
  DetailClient.mutation("ListMergeRequest"),
)

/** The head pipeline of a merge request and its jobs: its tab and the failed jobs. */
export const pipelineAtom = Atom.family((reference: string) =>
  refreshedOnRead(DetailClient.query("ListMergeRequestPipeline", askOf(reference))),
)

/** The commits of a merge request, newest first. */
export const commitsAtom = Atom.family((reference: string) =>
  refreshedOnRead(DetailClient.query("ListMergeRequestCommits", askOf(reference))),
)
