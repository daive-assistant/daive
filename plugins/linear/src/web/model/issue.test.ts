import { describe, expect, it } from "@effect/vitest"
import { doneOf, imagesAsLinks } from "./issue.ts"

const URL = "https://linear.app/acme/issue/ENG-7"

describe("the text of an issue's page", () => {
  it("turns each image into a link to the issue in Linear", () => {
    expect(
      imagesAsLinks(
        'Before ![screen](https://uploads.linear.app/a/b.png?sig=1 "Shot") after',
        "Image, open in Linear",
        URL,
      ),
    ).toBe(`Before [Image, open in Linear](${URL}) after`)
    expect(imagesAsLinks("![](https://x/y.png)\n![a](<https://x/z.png>)", "Image", URL)).toBe(
      `[Image](${URL})\n[Image](${URL})`,
    )
  })

  it("leaves links and plain text as they are", () => {
    const text = "See [the doc](https://example.com/doc) and !important"
    expect(imagesAsLinks(text, "Image", URL)).toBe(text)
  })

  it("counts the closed sub-issues; one known by its key alone is not", () => {
    expect(
      doneOf([
        { state: { type: "completed" } },
        { state: { type: "canceled" } },
        { state: { type: "started" } },
        { state: null },
      ]),
    ).toBe(2)
  })
})
