import { afterEach, describe, expect, it } from "vitest"
import { dismissToast, MAX_TOASTS, shownToasts, toast } from "./toastStore.ts"

afterEach(() => {
  for (const shown of shownToasts()) dismissToast(shown.key)
})

describe("toast", () => {
  it("keeps the four newest, the oldest leaving first", () => {
    const keys = Array.from({ length: 6 }, (_, index) => toast({ title: `t${index}` }))
    expect(shownToasts().map((shown) => shown.key)).toEqual(keys.slice(-MAX_TOASTS))
  })

  it("replaces a toast of the same key, moved to the end with a new version", () => {
    toast({ key: "a", title: "first" })
    toast({ key: "b", title: "other" })
    toast({ key: "a", title: "again" })
    expect(shownToasts().map((shown) => [shown.key, shown.title, shown.version])).toEqual([
      ["b", "other", 1],
      ["a", "again", 2],
    ])
  })

  it("dismisses by key, and ignores an unknown one", () => {
    const key = toast({ title: "bye" })
    dismissToast("unknown")
    expect(shownToasts()).toHaveLength(1)
    dismissToast(key)
    expect(shownToasts()).toHaveLength(0)
  })
})
