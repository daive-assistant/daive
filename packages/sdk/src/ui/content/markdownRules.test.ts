import { describe, expect, it } from "vitest"
import { cutSource, isExternal, safeHref, safeImageSrc } from "./markdownRules.ts"

describe("safeHref", () => {
  it("lets the web and the app's routes through", () => {
    expect(safeHref("https://gitlab.example/team/api/-/merge_requests/42")).toBe(
      "https://gitlab.example/team/api/-/merge_requests/42",
    )
    expect(safeHref("HTTP://example.org")).toBe("HTTP://example.org")
    expect(safeHref("#/sessions/abc")).toBe("#/sessions/abc")
    expect(safeHref("#install")).toBe("#install")
  })

  it("refuses every other scheme and relative address", () => {
    for (const href of [
      "javascript:alert(1)",
      " javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html;base64,PHNjcmlwdD4=",
      "vbscript:msgbox",
      "file:///etc/passwd",
      "mailto:someone@example.org",
      "//evil.example",
      "/absolute",
      "relative.md",
    ]) {
      expect(safeHref(href)).toBeNull()
    }
  })

  it("asks the resolver for the rest, and checks what it answers", () => {
    const resolve = (href: string) =>
      href === "guide.md" ? "#/docs/core/guide" : href === "evil.md" ? "javascript:x" : null
    expect(safeHref("guide.md", resolve)).toBe("#/docs/core/guide")
    expect(safeHref("evil.md", resolve)).toBeNull()
    expect(safeHref("other.md", resolve)).toBeNull()
    expect(safeHref("asset.png", () => "//evil.example/x.png")).toBeNull()
    expect(safeHref("asset.png", () => "/docs-assets/core/x.png")).toBe("/docs-assets/core/x.png")
  })
})

describe("safeImageSrc", () => {
  it("loads only a same-origin path the resolver gives", () => {
    expect(safeImageSrc("https://tracker.example/pixel.png")).toBeNull()
    expect(safeImageSrc("https://tracker.example/pixel.png", () => null)).toBeNull()
    expect(safeImageSrc("shot.png", () => "/docs-assets/core/shot.png")).toBe(
      "/docs-assets/core/shot.png",
    )
    expect(safeImageSrc("shot.png", () => "https://cdn.example/shot.png")).toBeNull()
    expect(safeImageSrc("shot.png", () => "//cdn.example/shot.png")).toBeNull()
  })
})

describe("isExternal", () => {
  it("is true for the web only", () => {
    expect(isExternal("https://example.org")).toBe(true)
    expect(isExternal("#/runs")).toBe(false)
  })
})

describe("cutSource", () => {
  it("leaves a short text whole", () => {
    expect(cutSource("short", 10)).toEqual({ text: "short", cut: false })
    expect(cutSource("short", undefined)).toEqual({ text: "short", cut: false })
  })

  it("cuts at the last space near the limit", () => {
    expect(cutSource("one two three four", 15)).toEqual({ text: "one two three", cut: true })
    expect(cutSource("abcdefghij", 4)).toEqual({ text: "abcd", cut: true })
  })
})
