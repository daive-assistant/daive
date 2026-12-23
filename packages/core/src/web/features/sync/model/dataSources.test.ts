import type { ChannelStatus, DataSourceStatus } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { readStateOf, showsKey, sourceGroups, storeRows } from "./dataSources.ts"

const NOW = 1_000_000_000

const source = (
  owner: string,
  name: string,
  key: string,
  status: Partial<DataSourceStatus> = {},
): DataSourceStatus => ({
  id: `${owner}.${name}:${key}`,
  owner,
  source: name,
  key,
  label: { literal: name },
  state: "ok",
  readAt: NOW - 60_000,
  failingSince: null,
  message: null,
  nextAt: NOW + 60_000,
  rows: 3,
  live: false,
  ...status,
})

describe("Settings › Data sources", () => {
  it("groups the instances by plugin, in the order of the names, each source's together", () => {
    const groups = sourceGroups(
      [
        source("zeta", "items", "a"),
        source("acme", "builds", "main"),
        source("zeta", "views", "x"),
        source("zeta", "items", "b"),
      ],
      new Map([["zeta", "Alpha"]]),
    )
    assert.deepStrictEqual(
      groups.map((group) => [group.owner, group.name, group.sources.map(({ id }) => id)]),
      [
        ["acme", "acme", ["acme.builds:main"]],
        ["zeta", "Alpha", ["zeta.items:a", "zeta.items:b", "zeta.views:x"]],
      ],
    )
  })

  it("has a plugin with a connection there, even while it reads nothing", () => {
    const channel = { id: "chat.socket", owner: "chat" } as unknown as ChannelStatus
    const groups = sourceGroups([source("acme", "builds", "main")], new Map(), [channel])
    assert.deepStrictEqual(
      groups.map((group) => [group.owner, group.channels.length, group.sources.length]),
      [
        ["acme", 0, 1],
        ["chat", 1, 0],
      ],
    )
  })

  it("shows an instance's key only beside a source that has several", () => {
    const all = [
      source("acme", "items", "a"),
      source("acme", "items", "b"),
      source("acme", "x", ""),
    ]
    assert.isTrue(showsKey(all[0] as DataSourceStatus, all))
    assert.isFalse(showsKey(all[2] as DataSourceStatus, all))
  })

  it("says how an instance reads: failing since when, reading, never read, read when", () => {
    assert.deepStrictEqual(
      readStateOf(source("a", "s", "k", { state: "failing", failingSince: NOW - 5 }), NOW),
      { _tag: "Failing", since: NOW - 5 },
    )
    assert.deepStrictEqual(
      readStateOf(source("a", "s", "k", { state: "limited", nextAt: NOW + 5 }), NOW),
      { _tag: "Limited", nextAt: NOW + 5 },
    )
    assert.deepStrictEqual(readStateOf(source("a", "s", "k", { state: "reading" }), NOW), {
      _tag: "Reading",
    })
    assert.deepStrictEqual(
      readStateOf(source("a", "s", "k", { state: "idle", readAt: null }), NOW),
      {
        _tag: "Never",
      },
    )
    assert.deepStrictEqual(readStateOf(source("a", "s", "k"), NOW), {
      _tag: "Read",
      at: NOW - 60_000,
    })
  })

  it("counts the rows of each store, the stores in the order of their plugins' names", () => {
    const rows = storeRows(
      [
        { owner: "zeta", kinds: [{ kind: "a", rows: 2 }], bytes: 10 },
        {
          owner: "acme",
          kinds: [
            { kind: "b", rows: 1 },
            { kind: "c", rows: 4 },
          ],
          bytes: 20,
        },
      ],
      new Map([["zeta", "Alpha"]]),
    )
    assert.deepStrictEqual(
      rows.map((store) => [store.owner, store.name, store.rows]),
      [
        ["acme", "acme", 5],
        ["zeta", "Alpha", 2],
      ],
    )
  })
})
