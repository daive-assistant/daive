import { assert, describe, it } from "@effect/vitest"
import { Cause, Exit } from "effect"
import { RpcClientError } from "effect/rpc"
import { Socket } from "effect/socket"
import { PlatformMessages, Refused } from "../contracts/index.ts"
import { causeTextOf, failureTextOf, isConnectionLost } from "./client.ts"

describe("why a call failed", () => {
  it("is nothing for a success", () => {
    assert.isNull(failureTextOf(Exit.succeed(1)))
  })

  it("is a refusal's own sentence", () => {
    const text = PlatformMessages.text("unexpected")
    assert.deepStrictEqual(failureTextOf(Exit.fail(new Refused({ message: text }))), text)
  })

  it("is the message of an error or a defect, as written", () => {
    assert.deepStrictEqual(causeTextOf(Cause.die(new Error("boom"))), { literal: "boom" })
    assert.deepStrictEqual(causeTextOf(Cause.fail("plain")), { literal: "plain" })
  })
})

describe("a lost connection", () => {
  it("is a client error that is no defect, and nothing else", () => {
    assert.isFalse(isConnectionLost(new Error("boom")))
    assert.isFalse(isConnectionLost("closed"))
    const defect = new RpcClientError.RpcClientError({
      reason: new RpcClientError.RpcClientDefect({ message: "bad", cause: null }),
    })
    assert.isFalse(isConnectionLost(defect))
    const closed = new RpcClientError.RpcClientError({
      reason: new Socket.SocketCloseError({ code: 1006 }),
    })
    assert.isTrue(isConnectionLost(closed))
  })
})
