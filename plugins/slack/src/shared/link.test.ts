import { assert, describe, it } from "@effect/vitest"
import { threadOfLink } from "./link.ts"

const SPACE = { url: "https://acme.slack.com/" }
const of = (text: string) => threadOfLink(text, SPACE)

describe("the thread a link shows", () => {
  it("is the one its message starts, or the one its reply is in", () => {
    const thread = { _tag: "Thread", channel: "C0BACKEND", ts: "1766484000.000100" } as const
    assert.deepStrictEqual(
      of("  https://acme.slack.com/archives/C0BACKEND/p1766484000000100\n"),
      thread,
    )
    assert.deepStrictEqual(
      of(
        "https://acme.slack.com/archives/C0BACKEND/p1766484060000200?thread_ts=1766484000.000100&cid=C0BACKEND",
      ),
      thread,
    )
  })

  it("is none of a direct message, nor of another workspace", () => {
    assert.strictEqual(of("https://acme.slack.com/archives/D0ANA/p1766484000000100")._tag, "Direct")
    assert.strictEqual(
      of("https://globex.slack.com/archives/C0BACKEND/p1766484000000100")._tag,
      "OtherSpace",
    )
  })

  it("is none of anything else, a text that holds a link included", () => {
    for (const text of [
      "",
      "C0BACKEND:1766484000.000100",
      "see https://acme.slack.com/archives/C0BACKEND/p1766484000000100",
      "https://acme.slack.com/archives/C0BACKEND/p1766484000000100 and more",
      "https://acme.slack.com/archives/C0BACKEND",
      "https://acme.slack.com/archives/C0BACKEND/p12",
      "https://acme.slack.com/archives/U0ANA/p1766484000000100",
      "https://acme.slack.com/archives/C0BACKEND/p1766484000000100?thread_ts=elsewhere",
      "https://acme.slack.com.example.com/archives/C0BACKEND/p1766484000000100",
      "ftp://acme.slack.com/archives/C0BACKEND/p1766484000000100",
    ]) {
      assert.strictEqual(of(text)._tag, "NotALink", text)
    }
  })
})
