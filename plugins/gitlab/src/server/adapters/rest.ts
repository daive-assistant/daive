import { makeRemoteClient, type RemoteClient, type SecretHandle } from "@daive/sdk/server"

/** Where to read and with what. */
export interface Connection {
  /** The instance's address as the person wrote it (`https://gitlab.example.com`). */
  readonly url: string
  readonly token: SecretHandle
}

/** The API root of an instance: its address (a path kept, for an instance under one), `/api/v4`. */
export const apiRootOf = (url: string): string => `${url.replace(/\/+$/, "")}/api/v4`

/** The REST client of GitLab (API v4): a read tried again, a write sent once, the token a header. */
export type GitLabRest = RemoteClient<Connection>

export const makeRest = makeRemoteClient<Connection>({
  root: (connection) => apiRootOf(connection.url),
  auth: { bearer: (connection) => connection.token },
})
