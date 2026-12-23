import { describe, expect, it } from "@effect/vitest"
import { type Part, partsOf } from "./mrkdwn.ts"

const text = (words: string): Part => ({ _tag: "Text", text: words })
const link = (href: string, words: string, address: string | null): Part => ({
  _tag: "Link",
  href,
  text: words,
  address,
})

describe("the words of a message", () => {
  it("reads bold, code and a block of code, and leaves the rest as it was written", () => {
    expect(partsOf("It is *not `done`* yet, see `a_b`.")).toEqual([
      text("It is "),
      { _tag: "Bold", parts: [text("not "), { _tag: "Code", text: "done", block: false }] },
      text(" yet, see "),
      { _tag: "Code", text: "a_b", block: false },
      text("."),
    ])
    expect(partsOf("```\nconst a = *1*\n```")).toEqual([
      { _tag: "Code", text: "const a = *1*", block: true },
    ])
    for (const plain of ["2*3*4", "a * b * c", "*open", "`open", "```open", "_soft_", "**", ""]) {
      expect(partsOf(plain)).toEqual(plain === "" ? [] : [text(plain)])
    }
  })

  it("gives back what Slack escapes, once, and no HTML", () => {
    expect(partsOf("&lt;b&gt;hi&lt;/b&gt; &amp;lt; <!-- x -->")).toEqual([
      text("<b>hi</b> &lt; "),
      text("@-- x --"),
    ])
    expect(partsOf("`a &lt; b &amp;&amp; <http://acme.test|acme.test>`")).toEqual([
      { _tag: "Code", text: "a < b && acme.test", block: false },
    ])
  })

  it("shows where a link goes when its text does not say it", () => {
    expect(partsOf("<https://acme.test/a?b=1&amp;c=2>")).toEqual([
      link("https://acme.test/a?b=1&c=2", "https://acme.test/a?b=1&c=2", null),
    ])
    expect(partsOf("<http://acme.test|acme.test>")).toEqual([
      link("http://acme.test/", "acme.test", null),
    ])
    expect(partsOf("<https://evil.test/login|https://acme.test/login>")).toEqual([
      link("https://evil.test/login", "https://acme.test/login", "evil.test/login"),
    ])
    // A letter of another alphabet shows as what it is.
    expect(partsOf("<https://аcme.test|https://аcme.test>")).toEqual([
      link("https://xn--cme-5cd.test/", "https://аcme.test", "xn--cme-5cd.test"),
    ])
    expect(partsOf("<mailto:ana@acme.test|ana@acme.test>")).toEqual([
      link("mailto:ana@acme.test", "ana@acme.test", null),
    ])
  })

  it("keeps short what tells where a link goes, and what is written over it", () => {
    const [padded] = partsOf(`<https://evil.test|acme.test${"\u00a0".repeat(400)}login>`)
    expect(padded).toEqual(link("https://evil.test/", "acme.test login", "evil.test"))
    const [long] = partsOf(
      `<https://evil.test/${"a".repeat(80)}|https://acme.test/${"b".repeat(400)}>`,
    )
    expect(long).toMatchObject({
      text: `https://acme.test/${"b".repeat(102)}…`,
      address: `evil.test/${"a".repeat(39)}…`,
    })
    // The end of a host is what tells whose it is.
    const host = `accounts.acme.test.${"a.".repeat(40)}evil.test`
    const [deep] = partsOf(`<https://${host}|here>`)
    expect(deep).toMatchObject({ address: `…${host.slice(-60)}` })
    expect(partsOf("<mailto:eve@evil.test|ana@acme.test>")).toEqual([
      link("mailto:eve@evil.test", "ana@acme.test", "eve@evil.test"),
    ])
  })

  it("opens nothing but the web and a mailbox", () => {
    expect(partsOf("<javascript:alert(1)|here>")).toEqual([text("here (javascript:alert(1))")])
    expect(partsOf("<slack://open>")).toEqual([text("slack://open")])
  })

  it("names people, channels, and those who are many", () => {
    expect(partsOf("<@U0ANA> in <#C0BACKEND|backend>, <#C0X|>")).toEqual([
      { _tag: "Person", id: "U0ANA" },
      text(" in "),
      { _tag: "Channel", id: "C0BACKEND", label: "backend" },
      text(", "),
      { _tag: "Channel", id: "C0X", label: null },
    ])
    expect(partsOf("<!here> <!subteam^S0|@ops> <!date^1766484000^{date}|Dec 23>")).toEqual([
      text("@here"),
      text(" "),
      text("@ops"),
      text(" "),
      text("Dec 23"),
    ])
  })
})
