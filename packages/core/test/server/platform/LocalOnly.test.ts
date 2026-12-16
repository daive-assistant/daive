import { assert, describe, it } from "@effect/vitest"
import { type Caller, isLocal } from "../../../src/server/platform/index.ts"

const page: Caller = {
  method: "GET",
  host: "localhost:5900",
  origin: "http://localhost:5900",
  upgrade: "websocket",
  fetchSite: "same-origin",
  ports: new Set([5900, 5901]),
}

describe("isLocal", () => {
  it("refuses a loopback page or host on a port that is not this Daive's", () => {
    assert.isFalse(isLocal({ ...page, origin: "http://localhost:4000" }))
    assert.isFalse(isLocal({ ...page, origin: "http://localhost" }))
    assert.isFalse(isLocal({ ...page, host: "localhost:4000" }))
    assert.isFalse(isLocal({ ...page, host: "localhost" }))
    assert.isTrue(isLocal({ ...page, origin: "http://localhost:5901" }))
  })

  it("lets the local web UI in, by any loopback name", () => {
    assert.isTrue(isLocal(page))
    assert.isTrue(isLocal({ ...page, host: "127.0.0.1:5901", origin: "http://127.0.0.1:5901" }))
    assert.isTrue(isLocal({ ...page, host: "[::1]:5901", origin: "http://[::1]:5901" }))
  })

  it("rejects a domain pointed at this machine (DNS rebinding)", () => {
    assert.isFalse(isLocal({ ...page, host: "evil.example" }))
    assert.isFalse(isLocal({ ...page, host: undefined }))
  })

  it("rejects another site's page, whatever it asks", () => {
    assert.isFalse(isLocal({ ...page, origin: "https://evil.example" }))
    assert.isFalse(isLocal({ ...page, origin: "https://localhost" }))
    assert.isFalse(isLocal({ ...page, origin: "null" }))
  })

  it("requires an origin of a WebSocket and of anything that is not a plain read", () => {
    assert.isFalse(isLocal({ ...page, origin: undefined }))
    assert.isFalse(isLocal({ ...page, origin: undefined, upgrade: undefined, method: "POST" }))
  })

  it("lets a plain read without origin in, unless another site's page makes it", () => {
    const read: Caller = { ...page, origin: undefined, upgrade: undefined }
    assert.isTrue(isLocal(read))
    assert.isTrue(isLocal({ ...read, fetchSite: "none" }))
    assert.isTrue(isLocal({ ...read, fetchSite: undefined }))
    assert.isFalse(isLocal({ ...read, fetchSite: "cross-site" }))
    assert.isFalse(isLocal({ ...read, fetchSite: "same-site" }))
  })
})
