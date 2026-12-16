import { assert, describe, it } from "@effect/vitest"
import {
  askedPortOf,
  FAKE_STORE_KEY,
  FORBIDDEN_REMOTE_PORTS,
  followedRemote,
  remoteAddressOf,
} from "../../src/server/FakeRemotes.ts"

describe("a fake remote's address", () => {
  it("is on the loopback alone", () => {
    assert.strictEqual(remoteAddressOf(51234), "http://127.0.0.1:51234")
  })

  it("asks again for the port it had, unless it is one a fake never takes", () => {
    assert.strictEqual(askedPortOf(undefined), 0)
    assert.strictEqual(askedPortOf(51234), 51234)
    for (const port of FORBIDDEN_REMOTE_PORTS) assert.strictEqual(askedPortOf(port), 0)
    assert.strictEqual(askedPortOf(0), 0)
    assert.strictEqual(askedPortOf(70000), 0)
  })

  it("moves the settings that point at it, and only those", () => {
    const before = remoteAddressOf(51234)
    const after = remoteAddressOf(52345)
    assert.deepStrictEqual(
      followedRemote(
        {
          address: before,
          api: `${before}/api/v4`,
          other: "http://127.0.0.1:512345",
          elsewhere: "https://example.test",
          count: 3,
        },
        before,
        after,
      ),
      { address: after, api: `${after}/api/v4` },
    )
  })

  it("keeps a fake world under short names only", () => {
    for (const key of ["world", "merge-requests", "v2_items"]) {
      assert.isTrue(FAKE_STORE_KEY.test(key), key)
    }
    for (const key of ["", "../escape", "World", "a/b", "-lead"]) {
      assert.isFalse(FAKE_STORE_KEY.test(key), key)
    }
  })
})
