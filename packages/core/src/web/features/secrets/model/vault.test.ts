import { NO_VAULT, type VaultSecret } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { bandOf, byOwner } from "./vault.ts"

const secret = (owner: string, name: string): VaultSecret => ({
  owner,
  name,
  from: null,
  destinations: [],
  claude: false,
  ask: false,
  updatedAt: 0,
  problem: null,
})

describe("the vault on the web", () => {
  it("has a band while it waits for me, and none otherwise", () => {
    assert.isNull(bandOf(NO_VAULT))
    assert.isNull(bandOf({ ...NO_VAULT, lock: "new" }))
    assert.isNull(bandOf({ ...NO_VAULT, lock: "open" }))
    assert.strictEqual(bandOf({ ...NO_VAULT, lock: "locked", plain: true }), "locked")
    assert.strictEqual(bandOf({ ...NO_VAULT, lock: "new", plain: true }), "plain")
    assert.strictEqual(bandOf({ ...NO_VAULT, lock: "open", plain: true }), "plain")
  })

  it("lists my secrets first, then each plugin's by its name", () => {
    const secrets = [
      secret("a", "token"),
      secret("b", "key"),
      secret("mine", "X"),
      secret("a", "y"),
    ]
    assert.deepStrictEqual(
      byOwner(secrets, (id) => (id === "a" ? "Zeta" : "Beta")).map(([owner, all]) => [
        owner,
        all.map((one) => one.name),
      ]),
      [
        ["mine", ["X"]],
        ["b", ["key"]],
        ["a", ["token", "y"]],
      ],
    )
  })
})
