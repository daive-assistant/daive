import { assert, describe, it } from "@effect/vitest"
import type { ChannelStatus, DataSourceStatus } from "../contracts/index.ts"
import { channelStatusOf, sourceStatusesOf } from "./sources.ts"

const status = (owner: string, source: string, key: string) =>
  ({ id: `${owner}.${source}:${key}`, owner, source, key }) as unknown as DataSourceStatus

describe("channelStatusOf", () => {
  it("gives a plugin's channel, by its name when it has several", () => {
    const all = ["chat.first", "chat.second", "mail.first"].map(
      (id) => ({ id, owner: id.split(".")[0] }) as unknown as ChannelStatus,
    )
    assert.strictEqual(channelStatusOf(all, "chat")?.id, "chat.first")
    assert.strictEqual(channelStatusOf(all, "chat", "second")?.id, "chat.second")
    assert.isNull(channelStatusOf(all, "mail", "second"))
    assert.isNull(channelStatusOf(all, "tracker"))
  })
})

describe("sourceStatusesOf", () => {
  it("keeps the instances of one source of one plugin", () => {
    const all = [
      status("incidents", "open", "all"),
      status("incidents", "resolved", "all"),
      status("gitlab", "open", "all"),
      status("incidents", "open", "other"),
    ]
    assert.deepStrictEqual(
      sourceStatusesOf(all, "incidents", "open").map((one) => one.id),
      ["incidents.open:all", "incidents.open:other"],
    )
    assert.deepStrictEqual(sourceStatusesOf(all, "tracker", "open"), [])
  })
})
