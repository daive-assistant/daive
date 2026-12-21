import { Notification } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  browserNotices,
  byDay,
  filterNotifications,
  isAbout,
  isGlanced,
  MAX_NOTICE_TOASTS,
  noticePlan,
  placesShown,
  readOnView,
  sessionOfHref,
} from "./notices.ts"

const notice = (id: string, extra: Partial<Notification> = {}): Notification =>
  new Notification({
    id,
    at: 1000,
    source: "core",
    kind: "session.waiting",
    title: { literal: id },
    body: null,
    level: "attention",
    href: `/sessions/${id}`,
    key: null,
    readAt: null,
    ...extra,
  })

describe("isAbout", () => {
  it("is the same page or a page under it, whatever the query", () => {
    expect(isAbout("/sessions/a", "/sessions/a")).toBe(true)
    expect(isAbout("/sessions/a?request=r", "/sessions/a")).toBe(true)
    expect(isAbout("/sessions/a", "/sessions/a/changes")).toBe(true)
    expect(isAbout("/sessions/a", "/sessions/ab")).toBe(false)
    expect(isAbout("/sessions/a", "/sessions")).toBe(false)
  })

  it("is never about Home, and nothing without a link", () => {
    expect(isAbout("/", "/")).toBe(false)
    expect(isAbout(null, "/sessions/a")).toBe(false)
  })
})

describe("readOnView", () => {
  it("reads the unread notices about the page I look at, only while the tab is visible", () => {
    const all = [notice("a"), notice("b"), notice("a2", { href: "/sessions/a", readAt: 5 })]
    expect(readOnView(all, "/sessions/a", true)).toEqual(["a"])
    expect(readOnView(all, "/sessions/a", false)).toEqual([])
    expect(readOnView(all, "/workspaces", true)).toEqual([])
  })

  it("reads too what is about a session a panel shows beside the page", () => {
    const all = [notice("a"), notice("b")]
    expect(readOnView(all, "/docs/core", true, ["/sessions/b"])).toEqual(["b"])
    expect(readOnView(all, "/docs/core", false, ["/sessions/b"])).toEqual([])
  })
})

describe("noticePlan", () => {
  it("toasts nothing of the first list: the catch-up stays in the bell", () => {
    expect(noticePlan(null, [notice("a")], "/", true)).toEqual({
      toast: [],
      read: [],
      seen: new Set(["a"]),
    })
  })

  it("toasts what is new and unread, the oldest first", () => {
    const seen = new Set(["old"])
    const plan = noticePlan(
      seen,
      [notice("b", { at: 3 }), notice("a", { at: 2 }), notice("old"), notice("r", { readAt: 1 })],
      "/",
      true,
    )
    expect(plan.toast.map(({ id }) => id)).toEqual(["a", "b"])
    expect(plan.read).toEqual([])
  })

  it("reads at once, without a toast, what is about the page I look at", () => {
    const plan = noticePlan(new Set(), [notice("a"), notice("b")], "/sessions/a", true)
    expect(plan.toast.map(({ id }) => id)).toEqual(["b"])
    expect(plan.read).toEqual(["a"])
  })

  it("reads at once what is about a session a panel shows beside the page", () => {
    const plan = noticePlan(new Set(), [notice("a"), notice("b")], "/docs/core", true, [
      "/sessions/b",
    ])
    expect(plan.toast.map(({ id }) => id)).toEqual(["a"])
    expect(plan.read).toEqual(["b"])
  })

  it("toasts even what is about my page while the tab is hidden", () => {
    const plan = noticePlan(new Set(), [notice("a")], "/sessions/a", false)
    expect(plan.toast.map(({ id }) => id)).toEqual(["a"])
    expect(plan.read).toEqual([])
  })

  it("keeps the newest four of a burst", () => {
    const burst = Array.from({ length: 7 }, (_, at) => notice(`n${at}`, { at }))
    const plan = noticePlan(new Set(), burst, "/", true)
    expect(plan.toast.length).toBe(MAX_NOTICE_TOASTS)
    expect(plan.toast.map(({ id }) => id)).toEqual(["n3", "n4", "n5", "n6"])
  })

  it("waits for a notice's words to toast it, and toasts it once they come", () => {
    // A plugin loaded again: its notices are back on the list before its catalogs are in.
    const todo = (id: string) => notice(id, { source: "todo", href: "/p/todo/list" })
    const list = [todo("due"), todo("overdue"), notice("a")]
    let words = false
    const worded = (one: Notification) => one.source !== "todo" || words
    const first = noticePlan(new Set(["a"]), list, "/plugins", true, [], worded)
    expect(first.toast).toEqual([])
    expect([...first.seen]).toEqual(["a"])
    words = true
    const then = noticePlan(first.seen, list, "/plugins", true, [], worded)
    expect(then.toast.map(({ id }) => id)).toEqual(["due", "overdue"])
    expect([...then.seen]).toEqual(["due", "overdue", "a"])
    expect(noticePlan(then.seen, list, "/plugins", true, [], worded).toast).toEqual([])
  })

  it("never toasts the catch-up, even when its words come after it", () => {
    const list = [notice("due", { source: "todo" })]
    const first = noticePlan(null, list, "/", true, [], () => false)
    expect(noticePlan(first.seen, list, "/", true, [], () => true).toast).toEqual([])
  })

  it("makes no toast for what has a line on the desk, and keeps it unread, while the tab is visible", () => {
    const quiet = (one: Notification) => one.id === "a"
    const plan = noticePlan(new Set(), [notice("a"), notice("b")], "/", true, [], () => true, quiet)
    expect(plan.toast.map(({ id }) => id)).toEqual(["b"])
    expect(plan.read).toEqual([])
    expect([...plan.seen]).toEqual(["a", "b"])
    // It never toasts later either: it is known.
    expect(
      noticePlan(plan.seen, [notice("a"), notice("b")], "/", true, [], () => true, quiet).toast,
    ).toEqual([])
  })

  it("toasts what has a line when the tab is hidden: the browser tells it", () => {
    const plan = noticePlan(
      new Set(),
      [notice("a")],
      "/",
      false,
      [],
      () => true,
      () => true,
    )
    expect(plan.toast.map(({ id }) => id)).toEqual(["a"])
  })

  it("reads at once what is about my page, quiet or not", () => {
    const plan = noticePlan(
      new Set(),
      [notice("a")],
      "/sessions/a",
      true,
      [],
      () => true,
      () => true,
    )
    expect(plan.read).toEqual(["a"])
    expect(plan.toast).toEqual([])
  })

  it("reads what is about my page without waiting for its words", () => {
    const plan = noticePlan(new Set(), [notice("a")], "/sessions/a", true, [], () => false)
    expect(plan.read).toEqual(["a"])
    expect([...plan.seen]).toEqual(["a"])
  })
})

describe("browserNotices", () => {
  it("shows what toasts while Daive is not in front, the switch on and the browser allowing", () => {
    const toasted = [notice("a"), notice("b")]
    const hidden = { visible: false, focused: false, on: true, granted: true }
    expect(browserNotices(toasted, hidden).map(({ id }) => id)).toEqual(["a", "b"])
    // Visible, but another window in front (the terminal): it still says it.
    const behind = { ...hidden, visible: true }
    expect(browserNotices(toasted, behind).map(({ id }) => id)).toEqual(["a", "b"])
    expect(browserNotices(toasted, { ...behind, focused: true })).toEqual([])
    expect(browserNotices(toasted, { ...hidden, on: false })).toEqual([])
    expect(browserNotices(toasted, { ...hidden, granted: false })).toEqual([])
  })
})

describe("byDay", () => {
  it("cuts the list into today, yesterday and earlier", () => {
    const now = new Date(2026, 11, 11, 15, 0).getTime()
    const today = new Date(2026, 11, 11, 9, 0).getTime()
    const yesterday = new Date(2026, 11, 10, 23, 0).getTime()
    const earlier = new Date(2026, 11, 2, 12, 0).getTime()
    const groups = byDay(
      [{ at: today }, { at: yesterday }, { at: yesterday - 1 }, { at: earlier }],
      now,
    )
    expect(groups.map(({ day, items }) => [day, items.length])).toEqual([
      ["today", 1],
      ["yesterday", 2],
      ["earlier", 1],
    ])
    expect(byDay([], now)).toEqual([])
  })
})

describe("filterNotifications", () => {
  it("keeps the unread ones, or all, of one source or all", () => {
    const all = [notice("a"), notice("b", { readAt: 1 }), notice("c", { source: "acme" })]
    expect(filterNotifications(all, "unread", null).map(({ id }) => id)).toEqual(["a", "c"])
    expect(filterNotifications(all, "all", "acme").map(({ id }) => id)).toEqual(["c"])
  })
})

describe("sessionOfHref", () => {
  it("reads the session a notice leads to, with or without a query", () => {
    expect(sessionOfHref("/sessions/a")).toBe("a")
    expect(sessionOfHref("/sessions/a?request=r1")).toBe("a")
    expect(sessionOfHref("/sessions/a/changes")).toBe(null)
    expect(sessionOfHref("/workspaces/a")).toBe(null)
    expect(sessionOfHref(null)).toBe(null)
  })
})

describe("placesShown", () => {
  it("gathers the panels' sessions and what a plugin shows, each once", () => {
    expect(placesShown(["a", "a"], ["/sessions/b", "/sessions/a"])).toEqual([
      "/sessions/a",
      "/sessions/b",
    ])
  })

  it("reads at once what a plugin shows beside the page, its toast never shown", () => {
    const shown = placesShown([], ["/sessions/b"])
    const plan = noticePlan(new Set(), [notice("a"), notice("b")], "/wall", true, shown)
    expect(plan.toast.map(({ id }) => id)).toEqual(["a"])
    expect(plan.read).toEqual(["b"])
    expect(readOnView([notice("b")], "/wall", true, shown)).toEqual(["b"])
  })
})

describe("a place shown without being read (glance)", () => {
  const glanced = ["/sessions/a"]
  const plan = (focused: boolean, visible = true) =>
    noticePlan(new Set(), [notice("a"), notice("b")], "/p/wall", visible, [], undefined, (one) =>
      isGlanced(one, glanced, focused),
    )

  it("makes no toast while the window has the focus, and reads nothing", () => {
    const quiet = plan(true)
    expect(quiet.toast.map(({ id }) => id)).toEqual(["b"])
    expect(quiet.read).toEqual([])
    expect(quiet.seen.has("a")).toBe(true)
  })

  it("toasts as anywhere else without the focus, and still reads nothing", () => {
    const loud = plan(false)
    expect(loud.toast.map(({ id }) => id)).toEqual(["a", "b"])
    expect(loud.read).toEqual([])
    const hidden = plan(true, false)
    expect(hidden.toast.map(({ id }) => id)).toEqual(["a", "b"])
    expect(hidden.read).toEqual([])
  })

  it("is about the place or a page under it, only with the focus", () => {
    expect(isGlanced(notice("a"), glanced, true)).toBe(true)
    expect(isGlanced(notice("a", { href: "/sessions/a?request=r" }), glanced, true)).toBe(true)
    expect(isGlanced(notice("a"), glanced, false)).toBe(false)
    expect(isGlanced(notice("b"), glanced, true)).toBe(false)
    expect(isGlanced(notice("n", { href: null }), glanced, true)).toBe(false)
  })

  it("is never read by what a glanced place shows beside the page", () => {
    expect(readOnView([notice("a")], "/p/wall", true, [])).toEqual([])
  })
})
