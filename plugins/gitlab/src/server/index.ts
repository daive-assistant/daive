import type { NoticeKind } from "@daive/sdk/contracts"
import { defineServerPlugin, makeConnection } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { GitLabMessages } from "../messages.ts"
import { EVENTS, NOTICE_NAMES, type NoticeName } from "../shared/events.ts"
import { GitLabRpcs } from "../shared/index.ts"
import { GitLabPlugin } from "../shared/plugin.ts"
import { makeRest } from "./adapters/rest.ts"
import { probe } from "./application/check.ts"
import { GitLab } from "./application/gitlab.ts"
import { registerKind } from "./application/kind.ts"
import { makeReader } from "./application/reader.ts"
import { readConnection } from "./application/settings.ts"
import { makeSources } from "./application/sources.ts"
import { makeFilters, makeViews } from "./application/views.ts"
import { GITLAB_STORE } from "./store.ts"

/** The kinds of notification the plugin sends: one for each event that tells, at its level. */
const LEVELS = {
  ready: "success",
  pipelineFailed: "error",
  pipelinePassed: "success",
  conflicts: "attention",
  toReview: "attention",
  newThreads: "attention",
  threadReplied: "attention",
  commitsPushed: "info",
  approved: "success",
  merged: "success",
  closed: "info",
} as const satisfies Record<NoticeName, NoticeKind["level"]>

export const NOTICES: ReadonlyArray<NoticeKind> = NOTICE_NAMES.map((kind) => ({
  kind,
  label: GitLabMessages.text(`notice.${kind}`),
  help: GitLabMessages.text(`notice.${kind}.help`),
  level: LEVELS[kind],
}))

/**
 * The plugin's parts, built once: the reads of GitLab, the views and filters I make, the data
 * sources, the service the RPCs hand over to, and the merge request kind of the catalog with its
 * two operations (a read, and the one write: posting a review).
 */
const Live = Layer.unwrap(
  Effect.gen(function* () {
    const reader = makeReader(yield* makeRest)
    const connection = yield* makeConnection({
      service: "GitLab",
      read: readConnection,
      where: (gitlab) => new URL(gitlab.url).host,
      probe: probe(reader),
    })
    const views = yield* makeViews
    const filters = yield* makeFilters
    const sources = yield* makeSources({ reader, connection })

    const handlers = GitLabRpcs.toLayer(
      Effect.gen(function* () {
        const gitlab = yield* GitLab
        return {
          WatchMergeRequestViews: () => gitlab.state,
          ListMergeRequest: (ask) => gitlab.byReference(ask),
          ListMergeRequestPipeline: (ask) => gitlab.pipelineByReference(ask),
          ListMergeRequestCommits: (ask) => gitlab.commitsByReference(ask),
          SaveMergeRequestView: (input) => views.save(input),
          DeleteMergeRequestView: ({ id }) => views.remove(id),
          SaveMergeRequestFilter: (input) => filters.save(input),
          DeleteMergeRequestFilter: ({ id }) => filters.remove(id),
          ListMergeRequestMatches: ({ query }) => gitlab.matches(query),
        }
      }),
    )
    const kind = Layer.effectDiscard(
      registerKind({
        sources,
        views,
        filters,
        origin: Effect.map(connection.optional, (on) => (on === null ? null : on.url)),
      }),
    )
    return Layer.merge(handlers, kind).pipe(
      Layer.provide(GitLab.make({ reader, connection, sources, views, filters })),
    )
  }),
)

export default defineServerPlugin(GitLabPlugin, {
  layer: Live,
  notices: NOTICES,
  events: EVENTS,
  store: GITLAB_STORE,
})
