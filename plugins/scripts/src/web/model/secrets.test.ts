import { assert, describe, it } from "vitest"
import { emptyScriptFile, secretUseOf } from "../../shared/script.ts"
import { approvalOf, withRequest, withSecret } from "./secrets.ts"

describe("the secrets a script declares", () => {
  it("are added once, and the key goes with the last one", () => {
    const one = withSecret(emptyScriptFile(), "ACME_TOKEN", true)
    assert.deepStrictEqual(withSecret(one, "ACME_TOKEN", true).secrets, ["ACME_TOKEN"])
    assert.notProperty(withSecret(one, "ACME_TOKEN", false), "secrets")
  })

  it("declare a request by its method and address, never with a query", () => {
    assert.deepStrictEqual(
      withRequest(emptyScriptFile(), "  POST   https://api.acme.com/deploys ")?.writes,
      ["POST https://api.acme.com/deploys"],
    )
    for (const wrong of ["GET https://a.com", "POST /deploys", "POST https://a.com/?x=1"]) {
      assert.isNull(withRequest(emptyScriptFile(), wrong), wrong)
    }
  })

  it("are approved by the vault for the folder as it is saved, and no other", () => {
    const file = {
      ...emptyScriptFile(),
      secrets: ["ACME_TOKEN"],
      writes: ["gitlab.add_labels", "POST https://api.acme.com/deploys"],
    }
    const use = secretUseOf("deploy", file, "d1")
    if (use === null) return assert.fail("no use")
    assert.deepStrictEqual(use, {
      user: "script:deploy",
      digest: "d1",
      secrets: ["ACME_TOKEN"],
      writes: ["POST https://api.acme.com/deploys"],
    })
    const vault = { lock: "open", uses: [use], asked: [] } as const
    assert.strictEqual(approvalOf(vault, use), "approved")
    const changed = { ...use, digest: "d2" }
    assert.strictEqual(approvalOf(vault, changed), "notApproved")
    assert.strictEqual(approvalOf({ ...vault, asked: [changed] }, changed), "asked")
    assert.strictEqual(approvalOf({ ...vault, lock: "locked" }, use), "closed")
    assert.isNull(secretUseOf("deploy", emptyScriptFile(), "d1"))
  })
})
