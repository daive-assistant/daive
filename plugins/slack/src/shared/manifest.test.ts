import { describe, expect, it } from "@effect/vitest"
import {
  boxesOf,
  createUrlOf,
  type ManifestBoxes,
  manifestOf,
  missingScopesOf,
  scopesOf,
} from "./manifest.ts"

/** The boxes, ticked in every way. */
const EVERY: ReadonlyArray<ManifestBoxes> = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({
  private: (n & 1) !== 0,
  direct: (n & 2) !== 0,
  post: (n & 4) !== 0,
}))

describe("the manifest of my Slack app", () => {
  it("is the one the real Slack took, for private channels and replies", () => {
    expect(manifestOf({ private: true, direct: false, post: true })).toEqual({
      display_information: {
        name: "Daive",
        description: "Reads the channels I am in, for me only, on my own machine.",
      },
      oauth_config: {
        scopes: {
          user: [
            "channels:read",
            "channels:history",
            "groups:read",
            "groups:history",
            "users:read",
            "chat:write",
          ],
        },
      },
      settings: {
        event_subscriptions: { user_events: ["message.channels", "message.groups"] },
        org_deploy_enabled: false,
        socket_mode_enabled: true,
        token_rotation_enabled: false,
      },
    })
  })

  it("asks for what the boxes say and nothing else, whatever they are", () => {
    for (const boxes of EVERY) {
      const manifest = manifestOf(boxes)
      const scopes = manifest.oauth_config.scopes.user
      const events = manifest.settings.event_subscriptions.user_events
      const about = (family: string) => [
        scopes.includes(`${family}:read`),
        scopes.includes(`${family}:history`),
        events.includes(`message.${family}`),
      ]
      expect(about("channels")).toEqual([true, true, true])
      expect(about("groups")).toEqual(Array(3).fill(boxes.private))
      expect(about("im")).toEqual(Array(3).fill(boxes.direct))
      expect(about("mpim")).toEqual(Array(3).fill(boxes.direct))
      expect(scopes.includes("chat:write")).toBe(boxes.post)
      expect(JSON.stringify(manifest)).not.toMatch(/search|files|admin|"bot/)
    }
  })

  it("opens Slack with the manifest filled in", () => {
    const manifest = manifestOf({ private: false, direct: true, post: false })
    const url = new URL(createUrlOf(manifest))
    expect(url.origin + url.pathname).toBe("https://api.slack.com/apps")
    expect(url.searchParams.get("new_app")).toBe("1")
    expect(JSON.parse(url.searchParams.get("manifest_json") ?? "")).toEqual(manifest)
  })
})

describe("what the app was made with", () => {
  it("reads the boxes back from the scopes", () => {
    for (const boxes of EVERY) expect(boxesOf(scopesOf(boxes))).toEqual(boxes)
  })

  it("misses nothing for the boxes it was made with, and posting once I allow it", () => {
    for (const boxes of EVERY) {
      expect(missingScopesOf(scopesOf(boxes), { post: false })).toEqual([])
      expect(missingScopesOf(scopesOf(boxes), { post: true })).toEqual(
        boxes.post ? [] : ["chat:write"],
      )
    }
  })

  it("names the half that is not there, and says nothing while nobody knows", () => {
    expect(missingScopesOf(["channels:read", "groups:read"], { post: false })).toEqual([
      "channels:history",
      "groups:history",
      "users:read",
    ])
    expect(missingScopesOf([], { post: true })).toEqual([])
  })
})
