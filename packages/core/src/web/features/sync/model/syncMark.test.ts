import type { DataSourceStatus } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { failingOwners, LATE_AFTER_MS, syncMarkOf } from "./syncMark.ts"

const NOW = 1_000_000_000

const source = (id: string, status: Partial<DataSourceStatus> = {}): DataSourceStatus => ({
  id,
  owner: "acme",
  source: "items",
  key: id,
  label: { literal: id },
  state: "ok",
  readAt: NOW - 60_000,
  failingSince: null,
  message: null,
  nextAt: NOW + 60_000,
  rows: 0,
  live: false,
  ...status,
})

describe("syncMarkOf", () => {
  it("says nothing before the server told, or when nothing is read", () => {
    assert.strictEqual(syncMarkOf(null, NOW), null)
    assert.strictEqual(syncMarkOf([], NOW), null)
  })

  it("is synced with the oldest of the last reads", () => {
    assert.deepStrictEqual(syncMarkOf([source("a"), source("b", { readAt: NOW - 120_000 })], NOW), {
      _tag: "Synced",
      readAt: NOW - 120_000,
    })
  })

  it("is late while an instance was never read", () => {
    assert.deepStrictEqual(syncMarkOf([source("a"), source("b", { readAt: null })], NOW), {
      _tag: "Late",
      readAt: null,
    })
  })

  it("is late once an instance is past its next read by more than a minute", () => {
    const overdue = source("a", { nextAt: NOW - LATE_AFTER_MS - 1 })
    assert.deepStrictEqual(syncMarkOf([overdue], NOW), { _tag: "Late", readAt: NOW - 60_000 })
  })

  it("is not late while the overdue instance is reading", () => {
    const reading = source("a", { state: "reading", nextAt: NOW - LATE_AFTER_MS - 1 })
    assert.strictEqual(syncMarkOf([reading], NOW)?._tag, "Synced")
  })

  it("is never failing for a service that limits the requests: it keeps the age of the last read", () => {
    const limited = source("a", { state: "limited", nextAt: NOW + 120_000 })
    assert.deepStrictEqual(syncMarkOf([limited, source("b")], NOW), {
      _tag: "Synced",
      readAt: NOW - 60_000,
    })
    assert.deepStrictEqual(failingOwners([limited]), [])
    // Limited before any read: late, never red.
    const never = source("a", { state: "limited", readAt: null })
    assert.deepStrictEqual(syncMarkOf([never], NOW), { _tag: "Late", readAt: null })
  })

  it("names the failing instances and their plugins once each, since the first failed", () => {
    const all = [
      source("a", { state: "failing", failingSince: NOW - 5_000, owner: "acme" }),
      source("b", { state: "failing", failingSince: NOW - 9_000, owner: "acme" }),
      source("c", { owner: "zeta" }),
    ]
    assert.deepStrictEqual(syncMarkOf(all, NOW), {
      _tag: "Failing",
      readAt: NOW - 60_000,
      since: NOW - 9_000,
      labels: [{ literal: "a" }, { literal: "b" }],
      owners: ["acme"],
    })
    assert.deepStrictEqual(failingOwners(all), ["acme"])
    assert.deepStrictEqual(failingOwners([source("c")]), [])
  })
})
