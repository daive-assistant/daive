import {
  type GraphQLClient,
  makeGraphQLClient,
  makeRemoteClient,
  type RemoteClient,
  type SecretHandle,
} from "@daive/sdk/server"
import { Effect } from "effect"
import type { Headers, HttpClient } from "effect/http"
import { refusalOf } from "../domain/errors.ts"
import { graphqlUrlOf, restRootOf } from "../domain/urls.ts"

/**
 * The one file that talks to GitHub, over the core's requests to an outside service (`Remote.ts`):
 * GraphQL for the reads, REST for the writes and the few reads GraphQL does not give. The token goes
 * as a bearer, by its name: the vault puts it in place as the request leaves.
 */

/** Where GitHub is, and with what token. */
export interface Connection {
  /** The site's address (`https://github.com`). */
  readonly url: string
  readonly token: SecretHandle
}

export interface GitHubClient {
  readonly rest: RemoteClient<Connection>
  readonly graphql: GraphQLClient<Connection>
}

/** The clients of GitHub's two APIs; `heard` is told the headers of every answer. */
export const makeGitHubClient = (
  heard: (headers: Headers.Headers) => Effect.Effect<void>,
): Effect.Effect<GitHubClient, never, HttpClient.HttpClient> => {
  const auth = { bearer: (connection: Connection) => connection.token }
  return Effect.all({
    rest: makeRemoteClient<Connection>({ root: ({ url }) => restRootOf(url), auth, heard }),
    graphql: makeGraphQLClient<Connection>({
      url: ({ url }) => graphqlUrlOf(url),
      auth,
      errorOf: refusalOf,
      span: "github.GraphQL.run",
      heard,
    }),
  })
}
