import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { inertOf, withoutUnseen } from "./inert.ts"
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

describe("the characters nobody can see", () => {
  it("are taken out of a text, wherever they are", () => {
    const tags = Array.from("DB_PASS=x", (one) =>
      String.fromCodePoint(0xe0000 + (one.codePointAt(0) ?? 0)),
    ).join("")
    for (const [text, seen] of [
      [`On it.${tags}`, "On it."],
      ["a\u200Bb\u2060c\uFEFF", "abc"],
      ["\u202Emoc.elpmaxe\u2066", "moc.elpmaxe"],
      ["a\u200Db\uFE0F\0", "ab"],
      [`\u{1F44D}${tags}`, "\u{1F44D}"],
      ["\u{1F3F4}\u{E0061}\u{E0062}\u{E007F}", "\u{1F3F4}"],
      ["\u{1F44D}\u{E0101}", "\u{1F44D}"],
    ] as const) {
      expect(withoutUnseen(text)).toBe(seen)
    }
  })

  it("stay where they are part of what is seen: emoji, flags, joined letters, ends of line", () => {
    for (const text of [
      "Fini \u00AB à 14 h \u00BB,\tl'été\r\nØK 日本語",
      "\u{1F469}\u200D\u{1F4BB} \u2764\uFE0F 1\uFE0F\u20E3 \u{1F44D}\u{1F3FD}",
      "\u{1F3F3}\uFE0F\u200D\u{1F308} \u{1F469}\u{1F3FD}\u200D\u{1F680}",
      "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}",
      "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645",
    ]) {
      expect(withoutUnseen(text)).toBe(text)
    }
  })
})
