import type { DataSourceStatus, Text } from "@daive/sdk/contracts"

/**
 * The state of the data sources in the sidebar's menu: a dot and the age of the last sync, the oldest of
 * the instances' last reads (null while one was never read).
 * - `Synced` while every instance was read and none is overdue;
 * - `Late` while one was never read or is past its next read by more than a minute;
 * - `Failing` while one fails, with their labels and plugins, and since when. A service that
 *   limits the requests (`limited`) is not failing: the mark keeps the age of the last read, and
 *   is never red for it.
 * Null when nothing is read, or before the server told.
 */
export type SyncMark =
  | { readonly _tag: "Synced"; readonly readAt: number }
  | { readonly _tag: "Late"; readonly readAt: number | null }
  | {
      readonly _tag: "Failing"
      readonly readAt: number | null
      readonly since: number
      readonly labels: ReadonlyArray<Text>
      /** The plugins whose sources fail, once each, in their order. */
      readonly owners: ReadonlyArray<string>
    }

/** How long past its next read an instance may still be waiting before the mark says it is late. */
export const LATE_AFTER_MS = 60_000

/** The dot's tone: synced, late, failing; the words beside it say it too. */
export const SYNC_MARK_TONES = {
  Synced: "success",
  Late: "waiting",
  Failing: "danger",
} as const satisfies Record<SyncMark["_tag"], "success" | "waiting" | "danger">

export const syncMarkOf = (
  sources: ReadonlyArray<DataSourceStatus> | null,
  now: number,
): SyncMark | null => {
  if (sources === null || sources.length === 0) return null
  const reads = sources.flatMap((source) => (source.readAt === null ? [] : [source.readAt]))
  const oldest = reads.length === sources.length ? Math.min(...reads) : null
  const failing = sources.filter((source) => source.state === "failing")
  if (failing.length > 0) {
    return {
      _tag: "Failing",
      readAt: oldest,
      since: Math.min(...failing.map((source) => source.failingSince ?? now)),
      labels: failing.map((source) => source.label),
      owners: [...new Set(failing.map((source) => source.owner))],
    }
  }
  const late = sources.some(
    (source) =>
      source.state !== "reading" &&
      (source.readAt === null || (source.nextAt !== null && now > source.nextAt + LATE_AFTER_MS)),
  )
  if (late || oldest === null) return { _tag: "Late", readAt: oldest }
  return { _tag: "Synced", readAt: oldest }
}

/** The plugins whose sources fail now, once each, in their order: what the palette may miss. */
export const failingOwners = (sources: ReadonlyArray<DataSourceStatus>): ReadonlyArray<string> => [
  ...new Set(sources.filter((source) => source.state === "failing").map(({ owner }) => owner)),
]
