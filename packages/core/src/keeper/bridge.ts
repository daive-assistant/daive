import type { BridgeProblem } from "./protocol.ts"

/**
 * A type of bridge, as the `keeper` entry of a plugin exports them (`export default [infisical]`).
 * Its code runs in the keeper, beside the values: it imports Node and its own folder, and nothing
 * else.
 */
export interface BridgeType {
  /** Its name in the plugin: `infisical`. */
  readonly type: string
  readonly label: string
  /** What I fill in to add one. */
  readonly fields: ReadonlyArray<BridgeField>
  /** How a secret is named in it. */
  readonly reference: { readonly label: string; readonly help: string }
  /** `null` when `settings` can work, else the sentence that says why not. */
  readonly check?: (settings: Readonly<Record<string, string>>) => string | null
  /** Opens it with what I filled in: nothing is sent before the first read. */
  readonly open: (settings: Readonly<Record<string, string>>) => OpenBridge
}

export interface BridgeField {
  readonly name: string
  readonly label: string
  readonly help?: string
  readonly secret?: boolean
  readonly default?: string
}

export type BridgeRead =
  | { readonly value: string }
  | { readonly problem: Exclude<BridgeProblem, "unknown-type" | "unusable"> }

export interface OpenBridge {
  /** The value `reference` names now. Never fails: what went wrong is its answer. */
  readonly read: (reference: string, signal: AbortSignal) => Promise<BridgeRead>
  /** Whether my credentials open it, reading no value. */
  readonly test: (signal: AbortSignal) => Promise<BridgeRead | { readonly problem: null }>
}

const isType = (value: unknown): value is BridgeType =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  typeof value.type === "string" &&
  /^[a-z][a-z0-9-]{0,39}$/.test(value.type) &&
  "open" in value &&
  typeof value.open === "function" &&
  "fields" in value &&
  Array.isArray(value.fields)

/** The types a module exports; throws when what it exports is not a list of them. */
export const typesOf = (file: string, module: { readonly default?: unknown }) => {
  const types: unknown = module.default
  if (!Array.isArray(types) || !types.every(isType)) {
    throw new Error(`${file} does not export a list of bridges by default.`)
  }
  return types as ReadonlyArray<BridgeType>
}
