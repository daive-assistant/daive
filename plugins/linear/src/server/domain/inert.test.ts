import { describe, expect, it } from "@effect/vitest"
import { inertDescriptionOf, inertOf } from "./inert.ts"

describe("Claude's text as it leaves for Linear", () => {
  it("mentions nobody: a person, a team or everyone", () => {
    expect(inertOf("cc @ana and @all")).toBe("cc \\@ana and \\@all")
    expect(inertOf("[Ana](@ana)")).not.toContain("](@ana)")
  })

  it("puts in code the address of someone's profile, which Linear makes a mention", () => {
    const ana = "https://linear.app/acme/profiles/ana"
    expect(inertOf(`Ask ${ana} or [Ana](${ana}).`)).toBe(`Ask \`${ana}\` or [Ana](\`${ana}\`).`)
    // Not an issue's address, nor another site's profile.
    expect(inertOf("https://linear.app/acme/issue/ENG-7")).toBe(
      "https://linear.app/acme/issue/ENG-7",
    )
    expect(inertOf("https://example.com/acme/profiles/ana")).toBe(
      "https://example.com/acme/profiles/ana",
    )
  })

  it("keeps a description's line that wakes nobody up, and makes a new one inert", () => {
    const ana = "https://linear.app/acme/profiles/ana"
    const update = inertDescriptionOf(`Owner: ${ana}`, `Owner: ${ana}\n\nAlso ${ana} and @bob`)
    expect(update).toEqual({
      _tag: "Update",
      text: `Owner: ${ana}\n\nAlso \`${ana}\` and \\@bob`,
      added: ["", `Also \`${ana}\` and \\@bob`],
      removed: [],
    })
    expect(inertDescriptionOf("Same", "Same")).toEqual({ _tag: "Unchanged" })
  })
})
