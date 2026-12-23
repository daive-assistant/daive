import { describe, expect, it } from "@effect/vitest"
import { plainOf } from "./plain.ts"

const NAMES = new Map([["U0ANA", "Ana Diaz"]])

describe("a message as it reads", () => {
  it("names people, channels and groups, and shows where a link goes", () => {
    for (const [text, plain] of [
      ["<@U0ANA> and <@U0NEW> and <@U0OLD|old>", "@Ana Diaz and @U0NEW and @old"],
      ["in <#C0BACKEND|backend> or <#C0X>", "in #backend or #C0X"],
      ["<!here> <!subteam^S1|@oncall> <!date^1^{date}|today>", "@here @oncall today"],
      ["<https://a.example/x|the docs>", "the docs (https://a.example/x)"],
      ["<https://a.example/x>", "https://a.example/x"],
      ["if a &lt; b &amp;&amp; c &gt; d", "if a < b && c > d"],
      // Undone once: what someone typed as an escape stays one.
      ["&amp;lt;b&amp;gt;", "&lt;b&gt;"],
      ["*bold*\n- one", "*bold*\n- one"],
    ] as const) {
      expect(plainOf(text, NAMES)).toBe(plain)
    }
  })
})
