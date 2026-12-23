import { assert, describe, it } from "@effect/vitest"
import { BrowserMessages } from "../../messages.ts"
import { elementRow, openRow } from "./rows.ts"

describe("a line of the conversation", () => {
  it("names the address without what it may carry", () => {
    assert.deepStrictEqual(
      openRow({ url: "http://localhost:4000/?token=abc" }),
      BrowserMessages.text("row.open", { address: "localhost:4000/?token=…" }),
    )
  })

  it("falls back to the tool's words while the input arrives", () => {
    const click = elementRow("row.click", "tool.click")
    assert.deepStrictEqual(click({}), BrowserMessages.text("tool.click"))
    assert.deepStrictEqual(
      click({ element: "Add to cart" }),
      BrowserMessages.text("row.click", { element: "Add to cart" }),
    )
  })
})
