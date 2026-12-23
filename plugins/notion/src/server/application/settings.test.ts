import { remoteErrorOfStatus } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { NotionMessages as M } from "../../messages.ts"
import { connectionTokenError, sayFailure } from "./settings.ts"

describe("sayFailure", () => {
  it("says that a connection's token is not mine, and leaves any other failure to the core", () => {
    assert.deepStrictEqual(sayFailure(connectionTokenError()), M.text("state.connectionToken"))
    assert.isNull(sayFailure(remoteErrorOfStatus(401)))
  })
})
