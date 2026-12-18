// @vitest-environment happy-dom
import { createElement } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "../internal/testRender.tsx"
import { Markdown } from "./Markdown.tsx"
import {
  cutSource,
  isExternal,
  safeHref,
  safeImageSrc,
  splitStable,
  withDefinitions,
} from "./markdownRules.ts"

afterEach(cleanup)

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

/** The blocks the texts are made of: what Claude writes, and what is hard to cut. */
const BLOCKS: ReadonlyArray<string> = [
  "The test fails because two rounds share one clock.",
  "I give each round its own clock,\nset from the invoice date, so the order no longer matters.",
  "```sh\npnpm vitest run test/invoice.test.ts\n```",
  "```ts\nconst a = 1\n\nconst b = 2\n```",
  "~~~\nplain\n\n```\nstill code\n~~~",
  "- one\n- two\n- three",
  "- loose one\n\n- loose two\n\n  goes on in the item",
  "1. first\n2. second\n\n   more of the second",
  "> A quote\n> on two lines",
  "> [!warning]\n> Careful.",
  "| a | b |\n| --- | --- |\n| 1 | 2 |",
  "## A heading",
  "Read [the docs][1] and [the guide][guide].",
  "[1]: https://example.org/docs",
  "[guide]: https://example.org/guide",
  "    indented code\n\n    still indented code",
  "A note[^n] here.\n\n[^n]: The note.",
  "***",
  "Hello <b>bold</b> and <i>raw</i> html.",
  "- item\n\n  ```sh\n  ls\n\n  ls -la\n  ```",
  "Text right before\n```\ncode right after text\n```\nand text right after.",
  "Setext heading\n---",
]

/** Forty texts, drawn from the blocks by a fixed sequence: the same every run. */
const TEXTS: ReadonlyArray<string> = Array.from({ length: 40 }, (_, index) => {
  let seed = index * 7919 + 17
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed
  }
  const count = 3 + (next() % 6)
  const blocks = Array.from({ length: count }, () => BLOCKS[next() % BLOCKS.length] ?? "")
  // Blocks apart by one blank line or two; one text in four ends without a line break.
  return blocks.join(index % 3 === 0 ? "\n\n\n" : "\n\n") + (index % 4 === 0 ? "" : "\n")
})

describe("splitStable", () => {
  it("gives back the source, and never changes a finished block, at every character", () => {
    for (const text of TEXTS) {
      let before: ReadonlyArray<string> = []
      for (let length = 0; length <= text.length; length++) {
        const prefix = text.slice(0, length)
        const { done, tail } = splitStable(prefix)
        expect([...done, tail].join("")).toBe(prefix)
        // Only a note takes the text back whole, here.
        if (done.length > 0 || !prefix.includes("[^")) {
          expect(done.slice(0, before.length)).toEqual(before)
        }
        before = done
      }
    }
  })

  it("cuts a text that can be cut", () => {
    const { done, tail, definitions } = splitStable(
      "One.\n\n```sh\nls\n```\nTwo [docs][1].\n\n- a\n\n- b\n\nThree.\n\n[1]: https://example.org\n",
    )
    expect(done).toEqual([
      "One.\n\n",
      "```sh\nls\n```\n",
      "Two [docs][1].\n\n",
      "- a\n\n- b\n\n",
      "Three.\n\n",
    ])
    expect(tail).toBe("[1]: https://example.org\n")
    expect(definitions).toBe("[1]: https://example.org")
  })

  it("keeps whole what it cannot cut faithfully", () => {
    for (const text of [
      "A note[^1].\n\nMore.\n\n[^1]: Here.",
      "<details>\n\nhidden\n\n</details>\n\nAfter.",
      "A [x][a].\n\n> [a]: https://quoted.example\n\nEnd.",
      "## Heading\n[a]: https://under-a-heading.example\n\nEnd [x][a].",
    ]) {
      expect(splitStable(text).done).toEqual([])
    }
  })

  it("leaves a block still open in the end, and copies each definition as the text reads it", () => {
    expect(splitStable("Done.\n\n```sh\nls\n\nmore").done).toEqual(["Done.\n\n"])
    expect(splitStable("Para.\n\n<details>\n\nhidden\n\nmore\n").done).toEqual(["Para.\n\n"])
    expect(
      splitStable('[a]: https://one.example\n  "Its title"\n\n[A]: https://two.example\n\nEnd.')
        .definitions,
    ).toBe('[a]: https://one.example\n  "Its title"')
    expect(withDefinitions("Para.\n\n", "[1]: https://x.example")).toBe(
      "[1]: https://x.example\n\nPara.\n\n",
    )
    expect(withDefinitions("Para.", "")).toBe("Para.")
  })

  it("draws the same page, cut in blocks or whole, definitions and notes included", async () => {
    for (const text of TEXTS) {
      const whole = await render(createElement(Markdown, { source: text }))
      const written = await render(
        createElement(Markdown, { source: text.slice(0, text.length >> 1), streaming: true }),
      )
      await written.rerender(createElement(Markdown, { source: text, streaming: true }))
      await written.rerender(createElement(Markdown, { source: text }))
      // Between two blocks the whole text has a line break the cut one has not: no difference drawn.
      const html = (rendered: { readonly container: HTMLElement }) =>
        rendered.container.innerHTML.replaceAll(">\n<", "><")
      expect(html(written)).toBe(html(whole))
      await whole.unmount()
      await written.unmount()
    }
  })
})
