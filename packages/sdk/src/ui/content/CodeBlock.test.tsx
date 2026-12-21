// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "../internal/testRender.tsx"
import { CodeBlock } from "./CodeBlock.tsx"

afterEach(cleanup)

/** The numbers of the gutter, in order. */
const numbersOf = (container: HTMLElement) =>
  [...container.querySelectorAll("code [aria-hidden]")].map((cell) => cell.textContent)

describe("CodeBlock", () => {
  it("counts its lines from 1", async () => {
    const { container } = await render(<CodeBlock code={"a\nb\n"} lineNumbers />)
    expect(numbersOf(container)).toEqual(["1", "2"])
  })

  it("counts from the first line it is given, a block taken from a file", async () => {
    const { container } = await render(<CodeBlock code={"a\nb\nc"} lineNumbers firstLine={98} />)
    expect(numbersOf(container)).toEqual(["98", "99", "100"])
  })
})
