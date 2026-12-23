import { assert, describe, it } from "@effect/vitest"
import type { Socket } from "effect/socket"
import { pluginSockets } from "../../../src/server/app/pluginSockets.ts"

/** What was opened, by address. */
const opening = (mode: "production" | "sandbox" | "test") => {
  const opened: Array<string> = []
  const open = pluginSockets((url) => {
    opened.push(url)
    return {} as Socket.WebSocketLike
  }, mode)
  const refusalOf = (url: string): string | null => {
    try {
      open(url)
      return null
    } catch (error) {
      return error instanceof Error ? error.message : "not an error"
    }
  }
  return { opened, refusalOf }
}

const SECURE = "wss://service.example/link?ticket=abc"
const LOCAL = "ws://127.0.0.1:4000/socket?ticket=abc"

describe("the connections a plugin opens", () => {
  it("go to a wss: address, and to this machine in a sandbox and in tests alone", () => {
    for (const mode of ["production", "sandbox", "test"] as const) {
      const { opened, refusalOf } = opening(mode)
      assert.isNull(refusalOf(SECURE))
      assert.strictEqual(refusalOf(LOCAL) === null, mode !== "production", mode)
      assert.deepStrictEqual(opened, mode === "production" ? [SECURE] : [SECURE, LOCAL])
    }
  })

  it("are refused anywhere else, by a reason that never quotes the address", () => {
    const { opened, refusalOf } = opening("sandbox")
    for (const url of [
      "ws://service.example/link?ticket=abc",
      "ws://localhost:4000/socket?ticket=abc",
      "ws://127.0.0.1.service.example/?ticket=abc",
      "https://service.example/link?ticket=abc",
      "not an address, ticket=abc",
    ]) {
      const refusal = refusalOf(url)
      assert.isNotNull(refusal, url)
      assert.notInclude(refusal ?? "", "ticket")
      assert.notInclude(refusal ?? "", "example")
    }
    assert.deepStrictEqual(opened, [])
  })
})
