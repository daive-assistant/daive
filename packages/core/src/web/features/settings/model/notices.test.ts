import { literal, type NoticeKindInfo } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { browserSupportOf, chosenWith, isOn, noticeGroups, notificationsPatch } from "./notices.ts"

const kind = (source: string, name: string): NoticeKindInfo => ({
  source,
  kind: name,
  label: literal(name),
  help: literal(`${name} help`),
  level: "info",
})

describe("Settings › Notifications", () => {
  it("groups the kinds by source: the core's first, then each plugin by its name", () => {
    const groups = noticeGroups(
      [
        kind("zeta", "a"),
        kind("core", "workspace.lost"),
        kind("core", "session.waiting"),
        kind("acme", "b"),
        kind("core", "session.finished"),
        kind("zeta", "c"),
        kind("nameless", "d"),
      ],
      new Map([
        ["zeta", "Alpha"],
        ["acme", "Beta"],
      ]),
    )
    assert.deepStrictEqual(
      groups.map((group) => [
        group.key,
        group.name,
        group.part,
        group.kinds.map((one) => one.kind),
      ]),
      [
        ["core:sessions", null, "sessions", ["session.waiting", "session.finished"]],
        ["core:other", null, "other", ["workspace.lost"]],
        ["zeta", "Alpha", null, ["a", "c"]],
        ["acme", "Beta", null, ["b"]],
        // A plugin whose name is not known yet goes by its id.
        ["nameless", "nameless", null, ["d"]],
      ],
    )
  })

  it("turns a kind off and on again by its key, a kind never touched being on", () => {
    const one = kind("acme", "built")
    const none = { muted: [], unmuted: [] }
    assert.isTrue(isOn(none, one))
    const off = chosenWith({ muted: ["core/session.failed"], unmuted: [] }, one, false)
    assert.deepStrictEqual(off, { muted: ["core/session.failed", "acme/built"], unmuted: [] })
    assert.isFalse(isOn(off, one))
    assert.deepStrictEqual(chosenWith(chosenWith(off, one, false), one, true), {
      muted: ["core/session.failed"],
      unmuted: [],
    })
  })

  it("turns on a kind off by default, and off again", () => {
    const quiet = { ...kind("acme", "built"), defaultOn: false }
    const none = { muted: [], unmuted: [] }
    assert.isFalse(isOn(none, quiet))
    const on = chosenWith(none, quiet, true)
    assert.deepStrictEqual(on, { muted: [], unmuted: ["acme/built"] })
    assert.isTrue(isOn(on, quiet))
    assert.deepStrictEqual(chosenWith(on, quiet, false), none)
  })

  it("sends the notifications whole, since the server replaces the key", () => {
    assert.deepStrictEqual(
      notificationsPatch({ browser: false, muted: ["a/b"], unmuted: ["c/d"] }, { browser: true }),
      { notifications: { browser: true, muted: ["a/b"], unmuted: ["c/d"] } },
    )
  })

  it("says what the browser allows", () => {
    assert.strictEqual(browserSupportOf(null), "unsupported")
    assert.strictEqual(browserSupportOf("default"), "ask")
    assert.strictEqual(browserSupportOf("granted"), "granted")
    assert.strictEqual(browserSupportOf("denied"), "denied")
    // No Notification on a page that is neither localhost nor HTTPS: the note says why.
    assert.strictEqual(browserSupportOf(null, false), "insecure")
  })
})
