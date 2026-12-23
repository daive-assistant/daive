import { describe, expect, it } from "@effect/vitest"
import {
  type InertRules,
  type InertUpdate,
  inertOf,
  inertUpdateOf,
  linePlacementOf,
  withoutMention,
} from "./inert.ts"

/** A service whose addresses of profiles are `https://tracker.example/<org>/profiles/<name>`. */
const TRACKER: InertRules = {
  profiles: /https?:\/\/tracker\.example\/[^/\s]+\/profiles\/[^\s)>\]"']+/,
}

describe("inertOf: what a plugin sends acts with nobody's rights", () => {
  it("escapes mentions, of a name, a team or everyone, however Markdown writes them", () => {
    expect(inertOf("Thanks @ana, and @team/backend (@bob.l).")).toBe(
      "Thanks \\@ana, and \\@team/backend (\\@bob.l).",
    )
    expect(inertOf("@all")).toBe("\\@all")
    expect(inertOf("cc @.dotted, _@ana_")).toBe("cc \\@.dotted, _\\@ana_")
    expect(inertOf("&#64;all ping, &#064;ana, &#x40;ana, &#X040;bob, &commat;ana")).toBe(
      "\\@all ping, \\@ana, \\@ana, \\@bob, \\@ana",
    )
    expect(inertOf("@&#97;ll ping, &#64;&#97;ll, @\\.dotted, @ alone")).toBe(
      "\\@&#97;ll ping, \\@&#97;ll, \\@\\.dotted, \\@ alone",
    )
    expect(inertOf("\\\\@ana")).toBe("\\\\\\@ana")
  })

  it("leaves alone what names nobody: an address, an escaped @, a slash", () => {
    expect(inertOf("me@example.com, me&#64;example.com, \\@ana, a / b, &amp;#64;ana")).toBe(
      "me@example.com, me@example.com, \\@ana, a / b, &amp;#64;ana",
    )
    // A line that starts with `/` is no concern of Markdown: a service that runs one says so.
    expect(inertOf("/approve")).toBe("/approve")
    expect(inertOf("/approve", { outsideCode: (line) => line.replace(/^\//, "\\/") })).toBe(
      "\\/approve",
    )
  })

  it("parts an @ from its name, for a service that reads mentions once the backslash is gone", () => {
    const at = { at: "@\u2060" }
    expect(inertOf("Thanks @ana, &#64;all (\\@bob)", at)).toBe(
      "Thanks @\u2060ana, @\u2060all (\\@\u2060bob)",
    )
    expect(inertOf("me@example.com", at)).toBe("me@example.com")
    expect(inertOf("`@ana`", at)).not.toContain("@ana")
  })

  it("opens no HTML block, where an escape would not hold", () => {
    expect(inertOf("<details>\n@all\n</details>\n> <div>\n- <!-- x -->\n 1. <p>\na <b>")).toBe(
      "\\<details>\n\\@all\n\\</details>\n> \\<div>\n- \\<!-- x -->\n 1. \\<p>\na <b>",
    )
    expect(inertOf("[^1]: <div>\n: <div>\n+---+\n| <div> |")).toBe(
      "[^1]: ./\\<div>\n: \\<div>\n\\+---+\n| <div> |",
    )
  })

  it("sends no link to a name, where a backslash is lost", () => {
    expect(inertOf("[x](@ana) [x](<%40ana>) [x](\n&#64ana)")).toBe(
      "[x](./\\@ana) [x](<./%40ana>) [x](\n./\\@ana)",
    )
    expect(inertOf("[x]: @ana\n[[@ana]] [[x|@ana]] [[ %40ana]]")).toBe(
      "[x]: ./\\@ana\n\\[[\\@ana]] \\[[x|\\@ana]] \\[[ %40ana]]",
    )
    expect(inertOf("a [[1, 2], [3]] [[page]] | [x](https://e.org/%40ana) |")).toBe(
      "a [[1, 2], [3]] [[page]] | [x](https://e.org/%40ana) |",
    )
    expect(inertOf("> [x](\n> @ana)\n\n[x](< %40ana>) [x]\\(%40ana) [x]&#40;%40ana)")).toBe(
      "> [x](\n> ./\\@ana)\n\n[x](< ./%40ana>) [x]\\(./%40ana) [x]&#40;./%40ana)",
    )
  })

  it("escapes the tags that make text of the code after them, or link to a name", () => {
    expect(inertOf('a <select> `@ana`\na <a href="%40ana">x</a> <b>x</b> <kbd>')).toBe(
      'a \\<select> `\\@ana`\na \\<a href="%40ana">x</a> <b>x</b> <kbd>',
    )
    expect(inertOf("`Map<string, Title>` \\<select> \\\\<select>")).toBe(
      "`Map<string, Title>` \\<select> \\\\\\<select>",
    )
    // The title of an alert is read twice: it is no longer one.
    expect(inertOf("> [!NOTE] cc @ana\n> [!TIP]\n> ok")).toBe(
      "> \\[!NOTE] cc \\@ana\n> [!TIP]\n> ok",
    )
  })

  it("puts in code each address of someone's profile, which the service would make a mention", () => {
    const ana = "https://tracker.example/acme/profiles/ana"
    expect(inertOf(`Ask ${ana} or [Ana](${ana}).`, TRACKER)).toBe(
      `Ask \`${ana}\` or [Ana](\`${ana}\`).`,
    )
    expect(inertOf(`see <${ana}>`, TRACKER)).toBe(`see <\`${ana}\`>`)
    // Its tag is escaped, as one that may name someone.
    expect(inertOf(`a <a href="${ana}">Ana</a>`, TRACKER)).toBe(`a \\<a href="\`${ana}\`">Ana</a>`)
    // Not without the rule, and not an address of something else.
    expect(inertOf(ana)).toBe(ana)
    expect(inertOf("https://tracker.example/acme/issue/ENG-1", TRACKER)).toBe(
      "https://tracker.example/acme/issue/ENG-1",
    )
    // Backticks in it: more around it, so that it stays code.
    expect(withoutMention("https://tracker.example/a/profiles/x`y", TRACKER)).toBe(
      "``https://tracker.example/a/profiles/x`y``",
    )
  })
})

describe("linePlacementOf: where the lines of a description stand, for sure", () => {
  it("tells code, comments and the lines that mention for sure", () => {
    const lines = ["Hi @ana", "", "```", "@x", "```", "", "<!-- @y -->", "", "`a` @b"]
    const placement = linePlacementOf(lines)
    expect(lines.map((_, at) => placement.quiet(at))).toEqual([
      false,
      false,
      true,
      true,
      true,
      false,
      true,
      false,
      false,
    ])
    expect(placement.code(3)).toBe(true)
    expect([...placement.mentioning]).toEqual(["Hi @ana"])
    expect(placement.reachesBack).toBe(false)
  })

  it("is unsure of everything from what lasts past its line", () => {
    const placement = linePlacementOf(["a", "", "$$", "", "@b"])
    expect(placement.block(0)).toBe("a")
    expect(placement.block(4)).toBeNull()
    expect(placement.reachesBack).toBe(true)
  })

  it("does not take a block whose first line says more than its language for code", () => {
    const placement = linePlacementOf(["```json render", "@x", "```"])
    expect(placement.quiet(1)).toBe(false)
  })
})

describe("inertUpdateOf: a description written again over the one read", () => {
  const sentOver = (current: string, wanted: string, rules?: InertRules) => {
    const update: InertUpdate = inertUpdateOf(current, wanted, rules)
    return update._tag === "Update" ? update.text : update
  }

  it("sends nothing when nothing changed, whatever the line ends", () => {
    expect(inertUpdateOf("a\nb", "a\r\nb")).toEqual({ _tag: "Unchanged" })
  })

  it("sends the lines already there as they are, and makes the new ones inert", () => {
    expect(
      inertUpdateOf(
        "Fixes the login.\n\nThanks @alice.",
        "Fixes the login.\n\nThanks @alice.\ncc @bob",
      ),
    ).toEqual({
      _tag: "Update",
      text: "Fixes the login.\n\nThanks @alice.\ncc \\@bob",
      added: ["cc \\@bob"],
      removed: [],
    })
  })

  it("leaves alone a mention that notified already, and a block that did not change", () => {
    const current = "Reviewers:\n- @alice\n- [ ] tests (@team/back-end, @bob.l)"
    expect(sentOver(current, `${current}\n- [x] done`)).toBe(`${current}\n- [x] done`)
    const block = "Run `@alice` then\n[ask @bob](https://example.com/@bob)."
    expect(sentOver(`Before\n\n${block}`, `Before, changed\n\n${block}\n\nMore @eve`)).toBe(
      `Before, changed\n\n${block}\n\nMore \\@eve`,
    )
  })

  it("escapes a mention a kept line holds once what kept it quiet is gone", () => {
    expect(inertUpdateOf("Steps:\n```\n@alice\n```", "Steps:\n@alice")).toEqual({
      _tag: "Update",
      text: "Steps:\n\\@alice",
      added: [],
      removed: ["```", "```"],
    })
    expect(sentOver("Hi\n\n    @alice", "Hi\n    @alice")).toBe("Hi\n    \\@alice")
  })

  it("puts in code a kept profile once what kept it quiet is gone", () => {
    const ana = "https://tracker.example/acme/profiles/ana"
    expect(sentOver(`Steps:\n\`\`\`\n${ana}\n\`\`\``, `Steps:\n${ana}`, TRACKER)).toBe(
      `Steps:\n\`${ana}\``,
    )
    // A new one too, and one kept where nothing changed is sent as it is.
    expect(sentOver(`Owner: ${ana}`, `Owner: ${ana}\n\nAlso ${ana}`, TRACKER)).toBe(
      `Owner: ${ana}\n\nAlso \`${ana}\``,
    )
  })

  it("refuses a line inside an HTML block a kept line opens, where escapes do not hold", () => {
    expect(inertUpdateOf("<details>\nold", "<details>\nold\n@all look")).toEqual({
      _tag: "InHtmlBlock",
      line: "@all look",
    })
    expect(inertUpdateOf("```\n<div>\n@alice\n</div>\n```", "<div>\n@alice\n</div>")).toEqual({
      _tag: "InHtmlBlock",
      line: "@alice",
    })
    const ana = "https://tracker.example/acme/profiles/ana"
    expect(
      inertUpdateOf(`\`\`\`\n<div>\n${ana}\n</div>\n\`\`\``, `<div>\n${ana}\n</div>`, TRACKER),
    ).toEqual({ _tag: "InHtmlBlock", line: ana })
  })

  it("runs what the service runs outside code only where it is", () => {
    const rules: InertRules = { outsideCode: (line) => line.replace(/^([ \t]*)!/, "$1\\!") }
    expect(sentOver("Plan:\n!go", "Plan:\n!go\nDone.", rules)).toBe("Plan:\n\\!go\nDone.")
    expect(sentOver("```\n!go\n```", "```\n!go\n```\n\nDone.", rules)).toBe(
      "```\n!go\n```\n\nDone.",
    )
  })
})
