import { assert, describe, it } from "@effect/vitest"
import { addressOf, isLocalAddress, isWebAddress, placeOf, shownUrl } from "./address.ts"

describe("where a page is", () => {
  it("is local for this machine alone, whatever the port", () => {
    for (const url of [
      "http://localhost:4000/x",
      "https://shop.localhost",
      "http://127.0.0.1:5173",
      "http://127.1/",
      "http://[::1]:80/",
      "about:blank",
    ]) {
      assert.isTrue(isLocalAddress(url), url)
    }
  })

  it("is not local for what only looks like it", () => {
    for (const url of [
      "http://localhost.evil.com",
      "http://127.0.0.1.nip.io",
      "http://localhost@evil.com",
      "http://0.0.0.0",
      "http://192.168.1.4",
      "http://[::ffff:127.0.0.1]",
      "file:///etc/hosts",
      "data:text/html,x",
    ]) {
      assert.isFalse(isLocalAddress(url), url)
    }
  })

  it("trusts an origin to the letter", () => {
    const trusted = ["https://staging.example.com"]
    assert.strictEqual(placeOf("https://staging.example.com/cart", trusted), "trusted")
    for (const url of [
      "http://staging.example.com",
      "https://staging.example.com:8443",
      "https://a.staging.example.com",
    ]) {
      assert.strictEqual(placeOf(url, trusted), "outside", url)
    }
  })

  it("goes to web addresses only", () => {
    assert.isTrue(isWebAddress("https://example.com"))
    assert.isFalse(isWebAddress("file:///etc/passwd"))
    assert.isFalse(isWebAddress("javascript:alert(1)"))
  })

  it("reads what I type as an address", () => {
    assert.strictEqual(addressOf("localhost:4000/a"), "http://localhost:4000/a")
    assert.strictEqual(addressOf(" example.com "), "https://example.com")
    assert.strictEqual(addressOf("http://example.com"), "http://example.com")
    assert.isNull(addressOf("file:///etc/passwd"))
    assert.isNull(addressOf("two words"))
  })

  it("writes an address down without what it may carry", () => {
    assert.strictEqual(
      shownUrl("https://ana:pw@example.com/a?token=abc&q=1#top"),
      "https://example.com/a?token=…&q=…",
    )
  })
})
