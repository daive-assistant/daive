import { literal, NewNotification, NOTIFICATIONS_KEPT, Notification } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  endedConditions,
  isAbout,
  pageOf,
  scrubbedNotification,
  withConditionEnded,
  withNotification,
} from "../../../src/server/notifications/index.ts"

const notice = (
  id: string,
  fields: Partial<{ source: string; key: string | null; href: string | null }> = {},
) =>
  new Notification({
    id,
    at: 0,
    source: fields.source ?? "core",
    kind: "session.failed",
    title: literal("fix-ci"),
    body: null,
    level: "error",
    href: fields.href ?? null,
    key: fields.key ?? null,
    readAt: null,
  })

describe("the rules of notifications", () => {
  it("keep the latest state of a thing: one per source and key, the newest first", () => {
    const kept = withNotification(
      [notice("old", { key: "session:1" }), notice("other", { key: "session:2" })],
      notice("new", { key: "session:1" }),
    )
    assert.deepStrictEqual(
      kept.map((n) => n.id),
      ["new", "other"],
    )
    // Another source may use the same key: it is another thing.
    const both = withNotification(
      [notice("a", { key: "k" })],
      notice("b", { key: "k", source: "hello" }),
    )
    assert.deepStrictEqual(
      both.map((n) => n.id),
      ["b", "a"],
    )
    // Without a key, nothing is replaced.
    assert.strictEqual(withNotification([notice("a")], notice("b")).length, 2)
  })

  it("keep at most NOTIFICATIONS_KEPT, the oldest leaving first", () => {
    const full = Array.from({ length: NOTIFICATIONS_KEPT }, (_, i) => notice(`n${i}`))
    const kept = withNotification(full, notice("latest"))
    assert.strictEqual(kept.length, NOTIFICATIONS_KEPT)
    assert.strictEqual(kept[0]?.id, "latest")
    assert.isFalse(kept.some((n) => n.id === `n${NOTIFICATIONS_KEPT - 1}`))
  })

  it("read on view: about the same page, whatever the query", () => {
    assert.strictEqual(pageOf("/sessions/s1?request=r1"), "/sessions/s1")
    assert.strictEqual(pageOf("#/sessions/s1/"), "/sessions/s1")
    assert.strictEqual(pageOf("/"), "/")
    const about = notice("a", { href: "/sessions/s1?request=r1" })
    assert.isTrue(isAbout(about, "/sessions/s1"))
    assert.isTrue(isAbout(about, "/sessions/s1?at=e3"))
    assert.isFalse(isAbout(about, "/sessions"))
    assert.isFalse(isAbout(about, "/sessions/s10"))
    assert.isFalse(isAbout(notice("b"), "/sessions/s1"))
  })

  it("read what ends with its condition, not what came after", () => {
    const ended = endedConditions(
      [
        { source: "core", key: "session:1" },
        { source: "core", key: "session:2" },
        { source: "hello", key: "session:1" },
      ],
      [{ source: "core", key: "session:2" }],
    )
    assert.deepStrictEqual(ended, [
      { source: "core", key: "session:1" },
      { source: "hello", key: "session:1" },
    ])
    const before = new Notification({ ...notice("before", { key: "session:1" }), at: 5 })
    const after = new Notification({ ...notice("after", { key: "session:1" }), at: 20 })
    const other = new Notification({ ...notice("other", { key: "session:2" }), at: 5 })
    const read = withConditionEnded(
      [after, before, other],
      { source: "core", key: "session:1" },
      10,
    )
    assert.deepStrictEqual(
      read.map((n) => [n.id, n.readAt]),
      [
        ["after", null],
        ["before", 10],
        ["other", null],
      ],
    )
  })

  it("end a condition of one kind for its notifications of that kind alone", () => {
    const read = withConditionEnded(
      [notice("failed", { key: "session:1" })],
      { source: "core", key: "session:1", kind: "session.waiting" },
      10,
    )
    assert.deepStrictEqual(
      read.map((n) => n.readAt),
      [null],
    )
    const same = withConditionEnded(
      [notice("failed", { key: "session:1" })],
      { source: "core", key: "session:1", kind: "session.failed" },
      10,
    )
    assert.deepStrictEqual(
      same.map((n) => n.readAt),
      [10],
    )
  })

  it("scrub every text a notification carries, its references kept", () => {
    const scrub = (text: string) => text.replaceAll("s3cret", "•••")
    const scrubbed = scrubbedNotification(
      new NewNotification({
        kind: "pipelineFailed",
        title: literal("s3cret in a title"),
        body: {
          key: "forge.failed",
          params: { why: "s3cret", count: 2, nested: literal("s3cret") },
        },
        href: "/p/forge?token=s3cret",
        key: "mr:s3cret",
        entity: { kind: "forge.merge_request", id: "42" },
        data: { list: ["s3cret", 1, { deep: "s3cret" }], flag: true },
      }),
      scrub,
    )
    assert.deepStrictEqual(scrubbed, {
      title: literal("••• in a title"),
      body: { key: "forge.failed", params: { why: "•••", count: 2, nested: literal("•••") } },
      href: "/p/forge?token=•••",
      key: "mr:•••",
      data: { list: ["•••", 1, { deep: "•••" }], flag: true },
    })
    const bare = scrubbedNotification(
      new NewNotification({ kind: "k", title: { key: "forge.title" } }),
      scrub,
    )
    assert.deepStrictEqual(bare, {
      title: { key: "forge.title" },
      body: null,
      href: null,
      key: null,
    })
  })
})
