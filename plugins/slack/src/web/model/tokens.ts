import type { ChannelStatus, DataSourceStatus, VaultState } from "@daive/sdk/contracts"
import { SlackPlugin, type SlackState } from "../../shared/index.ts"

/** The two tokens of the app, by the name of their setting. */
export type TokenName = "userToken" | "appToken"

/**
 * Where a token stands, as the vault says it: `closed` while the vault is locked, `waiting` when
 * it is there and I have not accepted the address it goes to, `problem` when its bridge does not
 * give it.
 */
export type TokenState = "closed" | "unset" | "waiting" | "problem" | "set"

/** Whether the vault can be used at all: locked, or not there. */
export const isClosed = (vault: VaultState): boolean =>
  vault.lock === "locked" || vault.lock === "absent"

export const tokenStateOf = (vault: VaultState, name: TokenName): TokenState => {
  if (isClosed(vault)) return "closed"
  const isIt = (one: { readonly owner: string; readonly name: string }) =>
    one.owner === SlackPlugin.id && one.name === name
  const secret = vault.secrets.find(isIt)
  if (secret === undefined) return "unset"
  if (secret.problem !== null) return "problem"
  return vault.pending.some(isIt) ? "waiting" : "set"
}

/** What keeps Slack from being read, or read live: the first that holds, `null` without one. */
export type Obstacle =
  | { readonly _tag: "Locked" }
  /** The address of Slack is not accepted for this token. */
  | { readonly _tag: "NotAccepted"; readonly token: TokenName }
  | { readonly _tag: "ScopeMissing"; readonly scopes: ReadonlyArray<string> }
  | { readonly _tag: "NotLive" }

export const obstacleOf = (state: SlackState, vault: VaultState): Obstacle | null => {
  if (isClosed(vault)) return { _tag: "Locked" }
  // Not connected yet: the page's own steps say what to do.
  if (!state.userToken) return null
  for (const token of ["userToken", "appToken"] as const) {
    if (tokenStateOf(vault, token) === "waiting") return { _tag: "NotAccepted", token }
  }
  if (state.missing.length > 0) return { _tag: "ScopeMissing", scopes: state.missing }
  return state.appToken ? null : { _tag: "NotLive" }
}

/** Whether nothing of Slack is read while it holds. Otherwise Slack is read, with less than it could. */
export const isBlocking = (obstacle: Obstacle): boolean =>
  obstacle._tag === "Locked" || (obstacle._tag === "NotAccepted" && obstacle.token === "userToken")

/** Whether what is read of Slack fails, or its live connection is refused, whatever the vault has. */
export const isFailing = (
  statuses: ReadonlyArray<Pick<DataSourceStatus, "state" | "message">>,
  socket: Pick<ChannelStatus, "state"> | null,
): boolean =>
  statuses.some((one) => one.state === "failing" && one.message !== null) ||
  socket?.state === "refused"

/** The host an address reaches, as the page says it; the address itself when it is not one. */
export const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).host : url)
