/**
 * What a read of a data source reads again of each merge request. The lists of a read give each
 * merge request's summary; its full read (the merge request, its approvals, threads, diff and
 * reviewers) is only read again when that summary moved or while its pipeline runs, and on a full
 * read: one someone asked for, the first, and one every `FULL_READ_EVERY_MS` at least, which
 * catches what moves without the summary (a job retried, the target branch moving on). Pure.
 */
import type { PipelineStatus } from "../../shared/model.ts"
import type { RestMergeRequest } from "./rest.ts"

/** A read on the clock reads every merge request in full at least this often. */
export const FULL_READ_EVERY_MS = 10 * 60_000

/**
 * What the lists say of a merge request that its full read depends on: `updated_at` moves on a
 * push, a comment, a label, a review; the merge status, the conflicts, the head commit and the
 * count of comments are computed apart from it, and are kept too.
 */
export const summaryOf = (item: RestMergeRequest): string =>
  JSON.stringify([
    item.updated_at,
    item.sha ?? null,
    item.detailed_merge_status ?? null,
    item.has_conflicts ?? null,
    item.user_notes_count ?? null,
  ])

/** A pipeline that has not ended: its status moves without the merge request's summary. */
export const isPipelineGoing = (status: PipelineStatus): boolean =>
  status === "running" || status === "pending"

/** Whether a read is a full one: someone asked for it, none was made yet, or the last is old. */
export const isFullRead = (input: {
  readonly asked: boolean
  readonly lastFullAt: number | null
  readonly now: number
}): boolean =>
  input.asked || input.lastFullAt === null || input.now - input.lastFullAt >= FULL_READ_EVERY_MS

/** What the store kept of a merge request's last full read. */
export interface KeptRead {
  /** Its summary in the lists then (`summaryOf`). */
  readonly summary: string
  readonly pipeline: PipelineStatus
}

/**
 * Whether a merge request the lists give can keep its last full read on a read that is not a
 * full one: its summary has not moved and its pipeline has ended.
 */
export const canKeep = (input: {
  readonly kept: KeptRead | undefined
  readonly summary: string
}): boolean =>
  input.kept !== undefined &&
  input.kept.summary === input.summary &&
  !isPipelineGoing(input.kept.pipeline)
