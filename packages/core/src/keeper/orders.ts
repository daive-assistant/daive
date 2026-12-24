import type { BridgeEntry } from "./code.ts"

/** What the `daive` command tells the keeper, once, over a pipe. */
export interface KeeperOrders {
  readonly home: string
  readonly port: number
  /** What the server proves itself with, made for this run. */
  readonly key: string
  readonly bridges: ReadonlyArray<BridgeEntry>
}

/** What it tells the keeper of a project being installed (`setup.ts`), which serves nothing. */
export type SetupOrders = Pick<KeeperOrders, "home" | "bridges">
