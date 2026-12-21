import { describe, expect, it } from "vitest"
import * as contracts from "../contracts/index.ts"
import * as web from "./index.ts"

describe("the subject of a new session", () => {
  it("is exported by the web entry, as the core's session kind named new", () => {
    expect(web.NEW_SESSION).toEqual({ kind: "session", name: "new" })
    expect(web.NEW_SESSION.kind).toBe(web.SESSION_ACTION_KIND)
    expect(web.NEW_SESSION).toBe(contracts.NEW_SESSION)
  })
})
