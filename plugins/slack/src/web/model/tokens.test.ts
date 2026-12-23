import { NO_VAULT, type VaultState } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { SLACK_URL, type SlackState } from "../../shared/index.ts"
import { isBlocking, obstacleOf, tokenStateOf } from "./tokens.ts"

const secret = (name: string) => ({
  owner: "slack",
  name,
  from: null,
  destinations: [],
  claude: false,
  ask: false,
  updatedAt: 1,
  problem: null,
})
const OPEN: VaultState = {
  ...NO_VAULT,
  lock: "open",
  secrets: [secret("userToken"), secret("appToken")],
}
const READY: SlackState = {
  url: SLACK_URL,
  userToken: true,
  appToken: true,
  who: null,
  scopes: [],
  missing: [],
  writes: true,
}
const pending = (name: string, owner = "slack"): VaultState => ({
  ...OPEN,
  pending: [{ owner, name, origin: "https://slack.com" }],
})

describe("where a token stands", () => {
  it("is what the vault says of it, and of nobody else's", () => {
    expect(tokenStateOf(OPEN, "userToken")).toBe("set")
    expect(tokenStateOf({ ...OPEN, secrets: [] }, "userToken")).toBe("unset")
    expect(tokenStateOf(pending("userToken"), "userToken")).toBe("waiting")
    expect(tokenStateOf(pending("userToken"), "appToken")).toBe("set")
    expect(tokenStateOf(pending("userToken", "other"), "userToken")).toBe("set")
    expect(tokenStateOf({ ...OPEN, lock: "locked" }, "userToken")).toBe("closed")
    // Before I chose a passphrase the vault holds nothing, and is not locked.
    expect(tokenStateOf({ ...NO_VAULT, lock: "new" }, "userToken")).toBe("unset")
  })
})

describe("what keeps Slack from being read", () => {
  it("tells the first that holds: the vault, the address, a scope, then the live token", () => {
    const missing = { ...READY, missing: ["groups:history"], appToken: false }
    expect(obstacleOf(missing, { ...OPEN, lock: "locked" })).toEqual({ _tag: "Locked" })
    expect(obstacleOf(missing, pending("userToken"))).toEqual({
      _tag: "NotAccepted",
      token: "userToken",
    })
    expect(obstacleOf(missing, OPEN)).toEqual({ _tag: "ScopeMissing", scopes: ["groups:history"] })
    expect(obstacleOf({ ...READY, appToken: false }, OPEN)).toEqual({ _tag: "NotLive" })
    expect(obstacleOf(READY, OPEN)).toBeNull()
  })

  it("stops everything only when the user token cannot be used", () => {
    expect(isBlocking({ _tag: "Locked" })).toBe(true)
    expect(isBlocking({ _tag: "NotAccepted", token: "userToken" })).toBe(true)
    expect(isBlocking({ _tag: "NotAccepted", token: "appToken" })).toBe(false)
    expect(isBlocking({ _tag: "ScopeMissing", scopes: ["chat:write"] })).toBe(false)
    expect(isBlocking({ _tag: "NotLive" })).toBe(false)
  })

  it("says nothing before I gave the user token: the steps do", () => {
    expect(obstacleOf({ ...READY, userToken: false, appToken: false }, OPEN)).toBeNull()
  })
})
