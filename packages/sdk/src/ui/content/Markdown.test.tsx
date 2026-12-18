// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "../internal/testRender.tsx"
import { Markdown } from "./Markdown.tsx"

afterEach(cleanup)

describe("Markdown", () => {
  it("never renders raw HTML", async () => {
    const { container } = await render(
      <Markdown
        source={'Hello <img src=x onerror="alert(1)"> <script>alert(2)</script> <b>bold</b>'}
      />,
    )
    expect(container.querySelector("img")).toBeNull()
    expect(container.querySelector("script")).toBeNull()
    expect(container.querySelector("b")).toBeNull()
    expect(container.innerHTML).not.toContain("onerror")
  })

  it("keeps the text of an unsafe link, without the link", async () => {
    const { container } = await render(
      <Markdown source="[click](javascript:alert(1)) and [file](file:///etc/passwd) and [web](https://example.org)" />,
    )
    const links = [...container.querySelectorAll("a")]
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["https://example.org"])
    expect(container.textContent).toContain("click")
    expect(container.textContent).toContain("file")
  })

  it("opens the web in a new tab, says so, and keeps the app's routes in place", async () => {
    const { container } = await render(
      <Markdown source="[web](https://example.org) and [runs](#/runs)" />,
      "en",
    )
    const [web, runs] = [...container.querySelectorAll("a")]
    expect(web?.getAttribute("target")).toBe("_blank")
    expect(web?.getAttribute("rel")).toContain("noopener")
    expect(web?.textContent).toContain("new tab")
    expect(runs?.getAttribute("target")).toBeNull()
  })

  it("shows an image as a link outside the docs, and loads none from the web", async () => {
    const conversation = await render(
      <Markdown source="![a chart](https://tracker.example/p.png)" />,
    )
    expect(conversation.container.querySelector("img")).toBeNull()
    expect(conversation.container.querySelector("a")?.textContent).toContain("a chart")

    const docs = await render(
      <Markdown
        variant="docs"
        source="![shot](shot.png) ![pixel](https://tracker.example/p.png)"
        resolveLink={(href) => (href === "shot.png" ? "/docs-assets/core/shot.png" : null)}
      />,
    )
    const images = [...docs.container.querySelectorAll("img")]
    expect(images.map((image) => image.getAttribute("src"))).toEqual(["/docs-assets/core/shot.png"])
  })

  it("shifts headings below the page's own, and renders GFM", async () => {
    const { container } = await render(
      <Markdown
        source={"# Title\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n\n~~old~~"}
      />,
    )
    expect(container.querySelector("h1")).toBeNull()
    expect(container.querySelector("h3")?.textContent).toBe("Title")
    expect(container.querySelector("table")).not.toBeNull()
    expect(container.querySelector("del")?.textContent).toBe("old")
    expect(container.querySelectorAll("[aria-label]").length).toBeGreaterThanOrEqual(2)
  })

  it("turns a GitHub alert into a callout", async () => {
    const { container } = await render(<Markdown source={"> [!WARNING]\n> Careful."} />, "en")
    const aside = container.querySelector("aside")
    expect(aside?.textContent).toContain("Warning")
    expect(aside?.textContent).toContain("Careful.")
    expect(container.querySelector("blockquote")).toBeNull()
  })

  it("swaps a reference for its chip, outside code", async () => {
    const { container } = await render(
      <Markdown
        source={"See team/api!42 and `team/api!42`."}
        references={(text) => {
          const start = text.indexOf("team/api!42")
          return start < 0 ? [] : [{ start, end: start + 11, chip: <mark>chip</mark> }]
        }}
      />,
    )
    expect(container.querySelectorAll("mark")).toHaveLength(1)
    expect(container.querySelector("code")?.textContent).toBe("team/api!42")
  })

  it("gives a code block the action the page brings for it, beside its copy button", async () => {
    const seen: Array<{ language: string | undefined; text: string }> = []
    const { container } = await render(
      <Markdown
        source={"```sh\nls -la\n```\n\n```ts\nconst a = 1\n```"}
        codeAction={(code) => {
          seen.push(code)
          return code.language === "sh" ? <button type="button">run</button> : null
        }}
      />,
    )
    expect(seen).toEqual([
      { language: "sh", text: "ls -la\n" },
      { language: "ts", text: "const a = 1\n" },
    ])
    const actions = [...container.querySelectorAll("figure button")].map(
      (button) => button.textContent,
    )
    expect(actions.filter((text) => text === "run")).toHaveLength(1)
  })

  it("cuts a long source and says so", async () => {
    const { container } = await render(
      <Markdown source={"word ".repeat(200)} maxLength={40} />,
      "en",
    )
    expect((container.textContent ?? "").length).toBeLessThan(200)
    expect(container.textContent).toContain("Text cut here")
  })

  it("keeps the nodes of what is written while the rest is written, and after", async () => {
    const parts = [
      "The test fails because two rounds share one clock.\n\n",
      "```sh\npnpm vitest run\n```\n",
      "I give each round [its own clock][1],",
      " set from the invoice date.\n\nThe change is in two files.",
      "\n\n[1]: https://example.org/clock\n",
    ]
    const run = () => <button type="button">run</button>
    const { container, rerender } = await render(
      <Markdown source={parts[0] ?? ""} streaming codeAction={run} />,
    )
    const first = container.querySelector("p")
    let source = parts[0] ?? ""
    await rerender(<Markdown source={`${source}\`\`\`sh\npnpm vit`} streaming codeAction={run} />)
    // A block still open has no action.
    expect(container.querySelectorAll("figure button")).toHaveLength(1)
    const code = container.querySelector("figure")
    for (const part of parts.slice(1)) {
      source += part
      await rerender(<Markdown source={source} streaming codeAction={run} />)
    }
    await rerender(<Markdown source={source} codeAction={run} />)
    expect(container.querySelector("p")).toBe(first)
    expect(container.querySelector("figure")).toBe(code)
    // Closed, its code has the action; the link defined below is a link.
    expect([...container.querySelectorAll("figure button")].map((b) => b.textContent)).toContain(
      "run",
    )
    expect(container.querySelector("a")?.getAttribute("href")).toBe("https://example.org/clock")
  })

  it("keeps its nodes when the whole text is read again", async () => {
    const { container, rerender } = await render(<Markdown source="One paragraph." />)
    const first = container.querySelector("p")
    await rerender(<Markdown source={"One paragraph.\n\nAnother."} />)
    expect(container.querySelector("p")).toBe(first)
  })
})
