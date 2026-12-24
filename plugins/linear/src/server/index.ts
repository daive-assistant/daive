import { Refused } from "@daive/sdk/contracts"
import { defineServerPlugin, makeConnection } from "@daive/sdk/server"
import { Effect, Layer, SubscriptionRef } from "effect"
import { LinearMessages as M } from "../messages.ts"
import { CHANGES_AT_MOST, LinearPlugin, LinearRpcs, type UnreadableFile } from "../shared/index.ts"
import { makeGraphQL } from "./adapters/graphql.ts"
import { probe } from "./application/check.ts"
import { makeFolders } from "./application/folders.ts"
import { makeGaps } from "./application/gaps.ts"
import { makeIssues } from "./application/issues.ts"
import { registerKind } from "./application/kind.ts"
import { makeNotices } from "./application/notices.ts"
import { registerOperations } from "./application/operations.ts"
import { readConnection } from "./application/settings.ts"
import { makePace, makeSync } from "./application/sync.ts"
import { issueViewOf, makeFollowing, makeViews, registerViewCraft } from "./application/views.ts"
import { makeWorks } from "./application/work.ts"
import { makeWriter, type WriteFailed } from "./application/writer.ts"

/** A write the writer did not make, as the RPC's refusal. */
const refusedOf = (failed: WriteFailed) => new Refused({ message: failed.message })

/**
 * The plugin's parts, built once: the client of Linear's GraphQL API and the pace its limits set,
 * the connection and its "Test connection", my views and the Linear views they follow, the copy in
 * the store, the work Daive does on each issue, what changed under it and where Linear is behind, the page of an issue, the issue kind of the catalog and its five operations, the one
 * door of the writes, and the RPCs the page reads and writes through.
 */
const Live = Layer.unwrap(
  Effect.gen(function* () {
    const pace = yield* makePace
    const graphql = yield* makeGraphQL(pace.heard)
    const connection = yield* makeConnection({
      service: "Linear",
      read: readConnection,
      where: (linear) => new URL(linear.url).host,
      probe: probe(graphql),
    })
    const views = yield* makeViews
    yield* registerViewCraft(views)
    const following = yield* makeFollowing({ graphql, connection, pace, views })
    const readOnlyTeams = yield* SubscriptionRef.make<ReadonlyArray<string>>([])
    const unreadableFolders = yield* SubscriptionRef.make<ReadonlyArray<UnreadableFile>>([])
    const works = yield* makeWorks
    const gaps = yield* makeGaps({ works })
    const notices = yield* makeNotices
    const sync = yield* makeSync({
      graphql,
      connection,
      pace,
      views,
      following,
      readOnlyTeams,
      unreadableFolders,
      works,
      gaps,
      notices,
    })
    const folders = yield* makeFolders({ sync, following, unreadable: unreadableFolders })
    const issues = yield* makeIssues({ graphql, connection, pace, sync, folders, works })
    const writer = yield* makeWriter({ graphql, connection, sync, readOnlyTeams })
    yield* registerKind({ sync, folders, issues, views, following })
    yield* registerOperations({ sync, issues, writer, following })
    return LinearRpcs.toLayer(
      Effect.succeed({
        WatchLinear: () => sync.state,
        WatchIssues: (query) => sync.issues(query),
        SaveIssueView: (input) => Effect.map(views.save(input), issueViewOf),
        RemoveIssueView: ({ id }) => views.remove(id),
        WatchIssue: ({ key }) => issues.watch(key),
        ListTeamValues: ({ team }) => issues.teamValues(team),
        ApplyIssueChanges: ({ changes }) =>
          Effect.gen(function* () {
            if (changes.length > CHANGES_AT_MOST) {
              return yield* new Refused({
                message: M.text("write.tooMany", { max: CHANGES_AT_MOST }),
              })
            }
            if (!(yield* writer.allowed)) {
              return yield* new Refused({ message: M.text("write.off") })
            }
            return yield* Effect.forEach(changes, (change) => writer.apply(change), {
              concurrency: 4,
            })
          }),
        AddIssueComment: (input) => Effect.mapError(writer.comment(input), refusedOf),
        SaveFolderRule: (input) => folders.save(input),
        DismissDrift: ({ ids }) => works.dismiss(ids),
        WatchBehind: () => sync.behind,
        IgnoreGaps: ({ items }) => gaps.ignore(items),
        CreateIssue: (input) =>
          writer.create(input).pipe(
            Effect.map(({ key }) => ({ key })),
            Effect.mapError(refusedOf),
          ),
      }),
    )
  }),
)

export default defineServerPlugin(LinearPlugin, { layer: Live })
