import { Schema } from "effect"

/**
 * The vault as anything but the keeper may know it: names, addresses and what I allowed, never a
 * value nor a part of one. The keeper is the process that holds the values and makes the requests
 * that need them.
 */

/** The owner of the secrets I add myself, for my scripts and for Claude. */
export const MY_SECRETS = "mine"

/** What one of my secrets may be called. */
export const MY_SECRET_NAME_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/

/** Why a bridge gave no value, or does not open. */
export const BridgeProblem = Schema.Literals([
  "missing",
  "refused",
  "unreachable",
  "unusable",
  "unknown-type",
])
export type BridgeProblem = typeof BridgeProblem.Type

/** One secret of the vault. */
export const VaultSecret = Schema.Struct({
  /** A plugin's id, or `mine`. */
  owner: Schema.String,
  name: Schema.String,
  /** The bridge that gives its value, and what the bridge finds it by. */
  from: Schema.NullOr(Schema.Struct({ bridge: Schema.String, reference: Schema.String })),
  /** The origins it may be sent to. */
  destinations: Schema.Array(Schema.String),
  /** Claude may name it in a session. */
  claude: Schema.Boolean,
  /** Every use by a script or by Claude asks me. */
  ask: Schema.Boolean,
  updatedAt: Schema.Number,
  problem: Schema.NullOr(BridgeProblem),
})
export type VaultSecret = typeof VaultSecret.Type

/** What a script may do with my secrets, once I approved it as it is. */
export const SecretUse = Schema.Struct({
  /** `script:<name>`. */
  user: Schema.String,
  /** The fingerprint of its code. */
  digest: Schema.String,
  secrets: Schema.Array(Schema.String),
  /** The writes that leave without asking me, each `<METHOD> <address>`. */
  writes: Schema.Array(Schema.String),
})
export type SecretUse = typeof SecretUse.Type

/** A bridge I added: where secrets of mine are read from. */
export const VaultBridge = Schema.Struct({
  id: Schema.String,
  /** `<plugin>/<type>`. */
  type: Schema.String,
  label: Schema.String,
  /** Its settings that are not secret. */
  settings: Schema.Record(Schema.String, Schema.String),
  known: Schema.Boolean,
  problem: Schema.NullOr(BridgeProblem),
  answeredAt: Schema.NullOr(Schema.Number),
})
export type VaultBridge = typeof VaultBridge.Type

export const VaultState = Schema.Struct({
  /**
   * `absent`: no keeper runs beside this server; `new`: I chose no passphrase yet; `locked`: it
   * waits for my passphrase; `open`: secrets may be used.
   */
  lock: Schema.Literals(["absent", "new", "locked", "open"]),
  /** Secrets an earlier Daive kept in clear are still on the disk. */
  plain: Schema.Boolean,
  /** The keeper's own page, where I unlock it and do whatever widens an access. */
  page: Schema.NullOr(Schema.String),
  secrets: Schema.Array(VaultSecret),
  /** Destinations plugins asked for, which I have not accepted. */
  pending: Schema.Array(
    Schema.Struct({ owner: Schema.String, name: Schema.String, origin: Schema.String }),
  ),
  /** What I approved, then what asks for it. */
  uses: Schema.Array(SecretUse),
  asked: Schema.Array(SecretUse),
  bridges: Schema.Array(VaultBridge),
  codeChanges: Schema.Array(
    Schema.Struct({
      file: Schema.String,
      change: Schema.Literals(["added", "changed", "removed"]),
    }),
  ),
})
export type VaultState = typeof VaultState.Type

/** The vault of a server beside which no keeper runs. */
export const NO_VAULT: VaultState = {
  lock: "absent",
  plain: false,
  page: null,
  secrets: [],
  pending: [],
  uses: [],
  asked: [],
  bridges: [],
  codeChanges: [],
}

/** Why a request that names a secret did not leave, or came back with nothing. */
export const SecretRefusal = Schema.Literals([
  "locked",
  "unknown-secret",
  "destination",
  "insecure",
  "placement",
  "bad-request",
  "not-for-claude",
  "confirm",
  "bridge",
  "network",
  "too-large",
  "too-many-redirects",
])
export type SecretRefusal = typeof SecretRefusal.Type

/** The keeper did not send a request, or got no answer for it. Never a value, nor a header. */
export class SecretRefused extends Schema.TaggedError<SecretRefused>()("SecretRefused", {
  code: SecretRefusal,
  secret: Schema.optionalKey(Schema.String),
  origin: Schema.optionalKey(Schema.String),
  problem: Schema.optionalKey(BridgeProblem),
  /** What the network said (`ECONNREFUSED`). */
  detail: Schema.optionalKey(Schema.String),
  /** It may have reached the service before it failed. */
  left: Schema.optionalKey(Schema.Boolean),
}) {}

/** What the keeper's page is opened on: a secret to add or to change, its destination suggested. */
export const vaultLinkOf = (
  page: string,
  about?: { readonly owner: string; readonly name: string; readonly to?: string | undefined },
): string => {
  if (about === undefined) return page
  const query = new URLSearchParams({ owner: about.owner, name: about.name })
  if (about.to !== undefined) query.set("to", about.to)
  return `${page}/?${query}`
}
