import { assert, describe, it } from "@effect/vitest"
import { type ChannelStatus, coreCatalogs, type DataSourceStatus } from "../contracts/index.ts"
import { CatalogRegistry, formatters } from "../i18n/index.ts"
import { sdkWebCatalogs } from "./messages.ts"
import { askedEveryMs, channelLineOf, type SyncLine, syncLineOf } from "./syncLine.ts"

const NOW = 1_800_000_000_000
const MINUTE = 60_000
const f = formatters("en")

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...sdkWebCatalogs]) catalogs.register(catalog)

const said = ({ text, tone }: SyncLine) => [catalogs.render(text, "en"), tone]

const status = (more: Partial<DataSourceStatus> = {}) => ({
  state: "ok" as const,
  readAt: NOW - 5 * MINUTE,
  nextAt: NOW - 4 * MINUTE,
  failingSince: null,
  live: false,
  ...more,
})

const channel = (more: Partial<ChannelStatus> = {}) => ({
  state: "open" as const,
  since: NOW - 60 * MINUTE,
  lastSignalAt: null,
  nextAt: null,
  ...more,
})

describe("the sync line of a list", () => {
  it("says live only when its channel is open and it was read since", () => {
    const live = status({ live: true, nextAt: NOW + 5 * MINUTE })
    assert.deepStrictEqual(said(syncLineOf(live, channel(), NOW)), ["Live", "success"])
    // Read again, it still is.
    const again = { ...live, state: "reading" as const, nextAt: null }
    assert.deepStrictEqual(said(syncLineOf(again, channel(), NOW)), ["Live", "working"])
    // Open, and not read since.
    assert.deepStrictEqual(said(syncLineOf(status(), channel(), NOW)), [
      "Not live · asking every minute",
      "waiting",
    ])
    // Read since, and its channel just fell.
    for (const state of ["shared", "lost", "refused", "limited", "connecting"] as const) {
      assert.deepStrictEqual(said(syncLineOf(live, channel({ state }), NOW)), [
        "Not live · asking every 10 minutes",
        "waiting",
      ])
    }
  })

  it("is no alarm, nor a wait, while its channel is not set up", () => {
    assert.deepStrictEqual(said(syncLineOf(status(), channel({ state: "notSetUp" }), NOW)), [
      "Not live · asking every minute",
      "neutral",
    ])
    assert.deepStrictEqual(said(syncLineOf(status({ nextAt: null }), channel(), NOW)), [
      "Not live",
      "waiting",
    ])
  })

  it("says how it was read when nothing speaks for it", () => {
    const lines = [
      status(),
      status({ state: "reading", nextAt: null }),
      status({ state: "idle", readAt: null, nextAt: null }),
      status({ state: "limited", nextAt: NOW + 5 * MINUTE }),
      status({ state: "limited", nextAt: NOW + 1000 }),
      status({ state: "failing", failingSince: NOW - MINUTE }),
    ].map((one) => said(syncLineOf(one, null, NOW)))
    assert.deepStrictEqual(lines, [
      ["Synced 5 minutes ago", "success"],
      ["Reading", "working"],
      ["Not read yet", "neutral"],
      ["Rate limited · next read in 5 min", "waiting"],
      ["Rate limited · next read soon", "waiting"],
      [`Failing since ${f.time(NOW - MINUTE)}`, "waiting"],
    ])
  })
})

describe("where a channel stands", () => {
  const line = (more: Partial<ChannelStatus>, everyMs: number | null = MINUTE) =>
    said(channelLineOf(channel(more), { service: "Chat", everyMs }, NOW))
  const since = f.time(NOW - 60 * MINUTE)

  it("is a sentence of its own for each state", () => {
    assert.deepStrictEqual(
      [
        line({ state: "connecting" }),
        line({}),
        line({ lastSignalAt: NOW - 2 * MINUTE }),
        line({ state: "shared" }),
        line({ state: "lost", nextAt: NOW + 40_000 }),
        line({ state: "refused" }),
        line({ state: "limited", nextAt: NOW + 9 * MINUTE }),
        line({ state: "notSetUp" }),
      ],
      [
        ["Connecting", "working"],
        [`Live since ${since} · no signal yet`, "success"],
        [`Live since ${since} · last signal 2 minutes ago`, "success"],
        [
          "Live, but shared: another connection of this app takes some of the signals. Daive keeps asking too.",
          "waiting",
        ],
        [`Lost at ${since} · next try in 40 s. Daive keeps asking meanwhile.`, "waiting"],
        ["Chat refused the connection. Check its token in Settings.", "warning"],
        [`Rate limited · next try ${f.time(NOW + 9 * MINUTE)}`, "waiting"],
        ["Not set up: Daive asks every minute.", "neutral"],
      ],
    )
  })

  it("has no hour to give while it is being tried, nor a pace when nothing is asked for", () => {
    assert.deepStrictEqual(line({ state: "lost" }), [
      `Lost at ${since} · next try now. Daive keeps asking meanwhile.`,
      "waiting",
    ])
    assert.deepStrictEqual(line({ state: "limited" }), ["Rate limited · next try now", "waiting"])
    assert.deepStrictEqual(line({ state: "notSetUp" }, null), ["Not set up", "neutral"])
  })

  it("takes the pace of the instance asked for the most often", () => {
    assert.strictEqual(
      askedEveryMs([status({ nextAt: NOW }), status(), status({ state: "failing" })]),
      MINUTE,
    )
    assert.isNull(askedEveryMs([status({ state: "reading", nextAt: null })]))
  })
})
