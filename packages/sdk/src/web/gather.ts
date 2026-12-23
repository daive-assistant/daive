import { GATHER_MS, type Gather } from "../contracts/index.ts"

const WAITS_MS = [
  GATHER_MS.min,
  30_000,
  60_000,
  120_000,
  300_000,
  600_000,
  900_000,
  1_800_000,
  GATHER_MS.max,
] as const

/** The waits to choose from, `current` always among them, none under `min`. Pure. */
export const waitsOf = (current: number, min: number = GATHER_MS.min): ReadonlyArray<number> =>
  [...new Set<number>([...WAITS_MS, current])].filter((ms) => ms >= min).toSorted((a, b) => a - b)

/** Its quiet changed: the longest wait is never under it. Pure. */
export const withQuiet = (gather: Gather, quietMs: number): Gather => ({
  quietMs,
  atMostMs: Math.max(quietMs, gather.atMostMs),
})
