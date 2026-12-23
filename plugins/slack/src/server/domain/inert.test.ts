import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { inertOf } from "./inert.ts"
import { plainOf } from "./plain.ts"

const NOBODY = new Map<string, string>()

describe("a text as it leaves for Slack", () => {
  it("mentions nobody, and hides no address behind words", () => {
    expect(inertOf("<!here> <@U0ANA> <https://evil.example|the runbook>")).toBe(
      "&lt;!here&gt; &lt;@U0ANA&gt; &lt;https://evil.example|the runbook&gt;",
    )
  })

  it("has each character escaped once, those of an escape too", () => {
    expect(inertOf("a && b &lt; c")).toBe("a &amp;&amp; b &amp;lt; c")
  })

  it.prop(
    "is read back as it was written, whatever it holds",
    [
      Schema.Array(
        Schema.Union([
          Schema.String,
          Schema.Literals(["<", ">", "&", "&lt;", "&amp;", "<!channel>", "<@U0ANA>", "|", "@here"]),
        ]),
      ),
    ],
    ([parts]) => {
      const text = parts.join("")
      const leaves = inertOf(text)
      expect(leaves).not.toMatch(/[<>]/)
      expect(leaves.replace(/&(amp|lt|gt);/g, "")).not.toContain("&")
      expect(plainOf(leaves, NOBODY)).toBe(text)
    },
  )
})
