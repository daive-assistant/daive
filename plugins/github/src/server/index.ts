import { defineServerPlugin, makeConnection } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { GitHubRpcs } from "../shared/index.ts"
import { GitHubPlugin } from "../shared/plugin.ts"
import { makeGitHubClient } from "./adapters/github.ts"
import { probe } from "./application/check.ts"
import { GitHub } from "./application/github.ts"
import { registerKinds } from "./application/kind.ts"
import { makePace } from "./application/pace.ts"
import { makeReader } from "./application/reader.ts"
import { readConnection } from "./application/settings.ts"
import { makeSources } from "./application/sources.ts"
import { makeFilters, makeViews, registerCrafts } from "./application/views.ts"

/**
 * The plugin's parts, built once: the reads of GitHub and their pace, the views and filters I make,
 * the data sources, the service the RPCs hand over to, and the two target kinds of the catalog
 * (pull requests, issues) with their operations and functions.
 */
const Live = Layer.unwrap(
  Effect.gen(function* () {
    const pace = yield* makePace
    const reader = makeReader(yield* makeGitHubClient(pace.heard), pace)
    const connection = yield* makeConnection({
      service: "GitHub",
      read: readConnection,
      where: ({ url }) => new URL(url).host,
      probe: probe(reader, pace),
    })
    const views = yield* makeViews
    const filters = yield* makeFilters
    yield* registerCrafts({ views, filters })
    const sources = yield* makeSources({ reader, pace, connection })

    const handlers = GitHubRpcs.toLayer(
      Effect.gen(function* () {
        const github = yield* GitHub
        return {
          WatchPullRequestViews: () => github.state,
          ListPullRequest: (ask) => github.byReference(ask),
          ListPullRequestCommits: (ref) => github.commitsByReference(ref),
          SavePullRequestView: (input) => views.save(input),
          DeletePullRequestView: ({ id }) => views.remove(id),
          SavePullRequestFilter: (input) => filters.save(input),
          DeletePullRequestFilter: ({ id }) => filters.remove(id),
          ListPullRequestMatches: ({ query }) => github.matches(query),
          ListReference: (ref) => github.found(ref),
          WatchIssues: () => github.issues,
          ListIssue: (ask) => github.issueByReference(ask),
          SetIssueState: ({ id, to }) => github.setIssueState(id, to),
          AddIssueComment: ({ id, text }) => github.addIssueComment(id, text),
        }
      }),
    )
    const kinds = Layer.effectDiscard(
      registerKinds({
        sources,
        views,
        filters,
        origin: Effect.map(connection.optional, (on) => on?.url ?? null),
      }),
    )
    return Layer.merge(handlers, kinds).pipe(
      Layer.provide(GitHub.make({ reader, pace, connection, sources, views, filters })),
    )
  }),
)

export default defineServerPlugin(GitHubPlugin, { layer: Live })
