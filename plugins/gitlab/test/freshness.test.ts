import { describe, expect, it } from "@effect/vitest"
import {
  canKeep,
  FULL_READ_EVERY_MS,
  isFullRead,
  summaryOf,
} from "../src/server/domain/freshness.ts"
import type { RestMergeRequest } from "../src/server/domain/rest.ts"

const item = (fields: Partial<RestMergeRequest> = {}): RestMergeRequest => ({
  id: 1042,
  iid: 42,
  project_id: 1,
  title: "A change",
  state: "opened",
  web_url: "https://gitlab.example.com/team/api/-/merge_requests/42",
  source_branch: "feature",
  target_branch: "main",
  author: { username: "camille" },
  references: { full: "team/api!42" },
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-14T10:00:00Z",
  sha: "abc",
  detailed_merge_status: "mergeable",
  has_conflicts: false,
  user_notes_count: 3,
  ...fields,
})

describe("what a read reads again", () => {
  it("moves with what the lists say a full read depends on, and nothing else", () => {
    const before = summaryOf(item())
    expect(summaryOf(item({ title: "Renamed" }))).toBe(before)
    for (const moved of [
      { updated_at: "2026-12-14T10:05:00Z" },
      { sha: "def" },
      { detailed_merge_status: "conflict" },
      { has_conflicts: true },
      { user_notes_count: 4 },
    ]) {
      expect(summaryOf(item(moved))).not.toBe(before)
    }
  })

  it("reads all when asked, the first time, and every 10 min", () => {
    expect(isFullRead({ asked: true, lastFullAt: 1_000, now: 1_000 })).toBe(true)
    expect(isFullRead({ asked: false, lastFullAt: null, now: 1_000 })).toBe(true)
    expect(isFullRead({ asked: false, lastFullAt: 0, now: FULL_READ_EVERY_MS - 1 })).toBe(false)
    expect(isFullRead({ asked: false, lastFullAt: 0, now: FULL_READ_EVERY_MS })).toBe(true)
  })

  it("keeps a read only when nothing moved and its pipeline ended", () => {
    const summary = summaryOf(item())
    const kept = { summary, pipeline: "success" as const }
    const base = { kept, summary }
    expect(canKeep(base)).toBe(true)
    expect(canKeep({ ...base, kept: undefined })).toBe(false)
    expect(canKeep({ ...base, summary: summaryOf(item({ sha: "def" })) })).toBe(false)
    expect(canKeep({ ...base, kept: { summary, pipeline: "running" } })).toBe(false)
    expect(canKeep({ ...base, kept: { summary, pipeline: "pending" } })).toBe(false)
    expect(canKeep({ ...base, kept: { summary, pipeline: "manual" } })).toBe(true)
  })
})
