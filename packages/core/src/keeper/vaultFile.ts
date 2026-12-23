import { randomBytes } from "node:crypto"
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs"
import { join } from "node:path"
import type { SecretSource, Use } from "./protocol.ts"
import type { Kdf, Sealed } from "./seal.ts"

/** The vault, in the state folder. */
export const VAULT_FILE = "secrets.vault.json"

/** Where Daive kept the secrets in clear before there was a vault. */
export const PLAIN_FILE = "secrets.json"

export interface KeptSecret {
  readonly owner: string
  readonly name: string
  /** `null` when a bridge gives it: that value is never written. */
  readonly value: string | null
  readonly from: SecretSource | null
  readonly destinations: ReadonlyArray<string>
  readonly claude: boolean
  readonly ask: boolean
  readonly updatedAt: number
}

export interface KeptBridge {
  readonly id: string
  readonly type: string
  readonly label: string
  readonly settings: Readonly<Record<string, string>>
  /** What opens it: always here, never in another bridge. */
  readonly secrets: Readonly<Record<string, string>>
}

/** What is sealed: all of it, the names too. */
export interface VaultContent {
  readonly secrets: ReadonlyArray<KeptSecret>
  readonly uses: ReadonlyArray<Use>
  readonly bridges: ReadonlyArray<KeptBridge>
}

export const EMPTY_CONTENT: VaultContent = { secrets: [], uses: [], bridges: [] }

/** The fingerprint of each file the keeper runs, by its name. */
export type CodeDigests = Readonly<Record<string, string>>

export interface VaultFile {
  readonly version: 1
  readonly kdf: Kdf
  /** The vault's key, sealed by the one my passphrase gives. */
  readonly wrapped: Sealed
  /** The content, sealed by the vault's key. */
  readonly sealed: Sealed
  /**
   * The code I last typed my passphrase in front of. In clear, as it is shown before I type it: it
   * tells me of a change, and proves nothing against someone who may write this file.
   */
  readonly code: CodeDigests
}

/** Where the keeper keeps its file, and finds what an earlier Daive left in clear. */
export interface VaultStorage {
  readonly read: () => string | null
  readonly write: (text: string) => void
  readonly readPlain: () => string | null
  readonly dropPlain: () => void
}

export class VaultUnreadable extends Error {
  constructor(reason: string) {
    super(`${VAULT_FILE} cannot be read: ${reason}`)
    this.name = "VaultUnreadable"
  }
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isSealed = (value: unknown): value is Sealed =>
  isRecord(value) &&
  typeof value.nonce === "string" &&
  typeof value.tag === "string" &&
  typeof value.data === "string"

export const readVaultFile = (text: string): VaultFile => {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new VaultUnreadable("it is not JSON.")
  }
  if (!isRecord(json)) throw new VaultUnreadable("it is not a vault.")
  if (json.version !== 1) throw new VaultUnreadable("a newer Daive wrote it.")
  const { kdf, wrapped, sealed, code } = json
  if (
    !isRecord(kdf) ||
    kdf.name !== "scrypt" ||
    typeof kdf.N !== "number" ||
    typeof kdf.r !== "number" ||
    typeof kdf.p !== "number" ||
    typeof kdf.salt !== "string" ||
    !isSealed(wrapped) ||
    !isSealed(sealed) ||
    !isRecord(code)
  ) {
    throw new VaultUnreadable("a part of it is missing.")
  }
  return json as unknown as VaultFile
}

/** The secrets an earlier Daive kept in clear (`secrets.json`, version 1); `[]` when none reads. */
export const readPlainSecrets = (text: string): ReadonlyArray<KeptSecret> => {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return []
  }
  if (!isRecord(json) || !isRecord(json.secrets)) return []
  return Object.entries(json.secrets).flatMap(([owner, names]) =>
    !isRecord(names)
      ? []
      : Object.entries(names).flatMap(([name, kept]) =>
          isRecord(kept) && typeof kept.value === "string" && kept.value !== ""
            ? [
                {
                  owner,
                  name,
                  value: kept.value,
                  from: null,
                  destinations: [],
                  claude: false,
                  ask: false,
                  updatedAt: typeof kept.updatedAt === "number" ? kept.updatedAt : 0,
                },
              ]
            : [],
        ),
  )
}

/** The files of `home`, the vault written whole or not at all, readable by me alone. */
export const storageIn = (home: string): VaultStorage => {
  const vault = join(home, VAULT_FILE)
  const plain = join(home, PLAIN_FILE)
  const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : null)
  return {
    read: () => read(vault),
    write: (text) => {
      mkdirSync(home, { recursive: true, mode: 0o700 })
      const next = `${vault}.${randomBytes(6).toString("hex")}.tmp`
      try {
        const file = openSync(next, "wx", 0o600)
        try {
          writeSync(file, text)
          fsyncSync(file)
        } finally {
          closeSync(file)
        }
        renameSync(next, vault)
      } catch (error) {
        rmSync(next, { force: true })
        throw error
      }
    },
    readPlain: () => read(plain),
    dropPlain: () => rmSync(plain, { force: true }),
  }
}
