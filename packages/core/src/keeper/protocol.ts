/**
 * What the keeper and the server say to each other, as plain data. The server names a secret and
 * says who asks; a value never crosses, in either direction.
 */

/** The owner of the secrets I add myself, for my scripts and for Claude. */
export const MINE = "mine"

/** What a secret of mine may be called: as an environment variable is, by habit. */
export const MY_SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/

/** Where the value of a secret comes from, when a bridge gives it. */
export interface SecretSource {
  /** The bridge's id. */
  readonly bridge: string
  /** What the bridge finds it by (`dev/daive/GITLAB_TOKEN`). */
  readonly reference: string
}

/** Why a bridge gave no value. */
export type BridgeProblem =
  /** It answered that this reference names nothing, or nothing it may read. */
  | "missing"
  /** It refused my credentials. */
  | "refused"
  /** It could not be reached, or answered something else. */
  | "unreachable"
  /** What it gave cannot be a secret: empty, or too short to be hidden in an answer. */
  | "unusable"
  /** The project no longer lists the plugin that knows this type of bridge. */
  | "unknown-type"

/** A secret as it may be told: never its value, nor a part of it. */
export interface SecretState {
  /** A plugin's id, or `mine`. */
  readonly owner: string
  readonly name: string
  readonly from: SecretSource | null
  /** The origins I accepted: it leaves for no other. */
  readonly destinations: ReadonlyArray<string>
  /** Claude may name it in a session. */
  readonly claude: boolean
  /** Every use by a script or by Claude asks me. */
  readonly ask: boolean
  readonly updatedAt: number
  /** What the last read of its bridge said, `null` when it went well or was not tried. */
  readonly problem: BridgeProblem | null
}

/** A destination something asked for, which I have not accepted. */
export interface PendingDestination {
  readonly owner: string
  readonly name: string
  readonly origin: string
}

/** What code of mine may do with my secrets, once I approved it as it is. */
export interface Use {
  /** Who asks: `script:<name>`. */
  readonly user: string
  /** The fingerprint of its code: another one is another user. */
  readonly digest: string
  /** The secrets of mine it names. */
  readonly secrets: ReadonlyArray<string>
  /** The writes that leave without asking, each `<METHOD> <address>`. */
  readonly writes: ReadonlyArray<string>
}

/** A bridge I added. */
export interface BridgeState {
  readonly id: string
  /** `<plugin>/<type>`. */
  readonly type: string
  readonly label: string
  /** Its settings that are not secret. */
  readonly settings: Readonly<Record<string, string>>
  /** The project still lists the plugin that knows its type. */
  readonly known: boolean
  /** What its last read or test said. */
  readonly problem: BridgeProblem | null
  /** When it last answered, epoch ms. */
  readonly answeredAt: number | null
}

/** A file of the keeper, or of a bridge it runs, that is not as I last unlocked the vault with. */
export interface CodeChange {
  readonly file: string
  readonly change: "added" | "changed" | "removed"
}

export interface KeeperState {
  /** `new`: I chose no passphrase yet, so there is no vault. */
  readonly lock: "new" | "locked" | "open"
  /** Secrets an earlier Daive kept in clear are still on the disk. */
  readonly plain: boolean
  /** The keeper's own page, where everything that widens an access is done. */
  readonly page: string | null
  /** Empty unless the vault is open: the names are sealed too. */
  readonly secrets: ReadonlyArray<SecretState>
  readonly pending: ReadonlyArray<PendingDestination>
  readonly uses: ReadonlyArray<Use>
  readonly asked: ReadonlyArray<Use>
  readonly bridges: ReadonlyArray<BridgeState>
  readonly codeChanges: ReadonlyArray<CodeChange>
}

/** Who asks for a request. */
export type Caller =
  | { readonly kind: "plugin"; readonly id: string }
  /** `confirmed`: I said yes to this very request on its card. */
  | {
      readonly kind: "code"
      readonly user: string
      readonly digest: string
      readonly confirmed: boolean
    }
  | { readonly kind: "claude"; readonly confirmed: boolean }

/** A request that names a secret in its headers (`Bearer {{ACME_TOKEN}}`), its body apart. */
export interface BrokeredRequest {
  readonly caller: Caller
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
}

export interface BrokeredAnswer {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
}

/** Why a request did not leave, or came back with nothing. */
export type RefusalCode =
  | "locked"
  | "unknown-secret"
  | "destination"
  | "insecure"
  | "placement"
  | "bad-request"
  | "not-for-claude"
  | "confirm"
  | "bridge"
  | "network"
  | "too-large"
  | "too-many-redirects"

export interface Refusal {
  readonly code: RefusalCode
  /** The secret it is about, when there is one. */
  readonly secret?: string
  readonly origin?: string
  readonly problem?: BridgeProblem
  /** What the network said (`ECONNREFUSED`). */
  readonly detail?: string
  /** The request may have reached the service before it failed. */
  readonly left?: boolean
}

export class RefusedError extends Error {
  readonly refusal: Refusal
  constructor(refusal: Refusal) {
    super(refusal.code)
    this.name = "RefusedError"
    this.refusal = refusal
  }
}

/** Whether a request may leave now, or must first be shown to me. */
export type Verdict = "free" | "ask"

/** The paths of the server's side of the keeper. */
export const SERVER_PATHS = {
  state: "/server/state",
  judge: "/server/judge",
  send: "/server/send",
  use: "/server/use",
  test: "/server/test",
  lock: "/server/lock",
} as const

/** The header that carries what a request or an answer says beside its body, as JSON in base64url. */
export const ENVELOPE_HEADER = "x-daive-envelope"

export const toEnvelope = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), "utf8").toString("base64url")

export const fromEnvelope = (text: string): unknown =>
  JSON.parse(Buffer.from(text, "base64url").toString("utf8"))
