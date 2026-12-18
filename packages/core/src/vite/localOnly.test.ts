import { assert, describe, it } from "@effect/vitest"
import { isOwnRequest } from "./localOnly.ts"

const PORT = 9833

describe("what Vite serves", () => {
  it("lets in Daive's own page, and the address I type", () => {
    for (const fetchSite of [undefined, "same-origin", "none"]) {
      assert.isTrue(isOwnRequest({ origin: undefined, fetchSite, port: PORT }), String(fetchSite))
    }
    for (const origin of ["http://localhost:9833", "http://127.0.0.1:9833", "http://[::1]:9833"]) {
      assert.isTrue(isOwnRequest({ origin, fetchSite: "same-origin", port: PORT }), origin)
    }
  })

  it("refuses a page of another port or site, to read a file or to open one as a page", () => {
    // Another port of localhost is the same site, not the same origin.
    for (const fetchSite of ["same-site", "cross-site"]) {
      assert.isFalse(isOwnRequest({ origin: undefined, fetchSite, port: PORT }), fetchSite)
    }
    for (const origin of [
      "http://localhost:8888",
      "https://localhost:9833",
      "https://evil.example",
      "null",
    ]) {
      assert.isFalse(isOwnRequest({ origin, fetchSite: undefined, port: PORT }), origin)
    }
    assert.isFalse(
      isOwnRequest({ origin: "http://localhost:9833", fetchSite: undefined, port: undefined }),
    )
  })
})
