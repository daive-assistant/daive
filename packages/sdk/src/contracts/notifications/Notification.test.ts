import { assert, describe, it } from "@effect/vitest"
import { isNoticeOn } from "./Notification.ts"

describe("isNoticeOn", () => {
  const none = { muted: [], unmuted: [] }

  it("receives a kind on by default until I mute it, by <source>/<kind>", () => {
    const failed = { source: "forge", kind: "pipelineFailed" }
    assert.isTrue(isNoticeOn(none, failed))
    assert.isFalse(isNoticeOn({ muted: ["forge/pipelineFailed"], unmuted: [] }, failed))
    assert.isTrue(
      isNoticeOn({ muted: ["forge/pipelineFailed"], unmuted: [] }, { ...failed, source: "core" }),
    )
  })

  it("receives a kind off by default only once I turn it on", () => {
    const quiet = { source: "acme", kind: "built", defaultOn: false }
    assert.isFalse(isNoticeOn(none, quiet))
    // Muting it changes nothing: it is off already.
    assert.isFalse(isNoticeOn({ muted: [], unmuted: ["acme/other"] }, quiet))
    assert.isTrue(isNoticeOn({ muted: [], unmuted: ["acme/built"] }, quiet))
  })
})
