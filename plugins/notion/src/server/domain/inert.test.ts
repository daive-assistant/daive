import { assert, describe, it } from "@effect/vitest"
import { type InertInput, inertOf, wakesUp } from "./inert.ts"

const ANA = "00000000-0000-4000-8000-0000000000a1"
const BOB = "00000000-0000-4000-8000-0000000000b2"
const PEOPLE = [
  { id: ANA, name: "Ana" },
  { id: BOB, name: "Bob" },
]
const PAGE = "https://app.notion.com/p/00000000000040008000000000000031"

const inert = (text: string, more: Partial<InertInput> = {}) =>
  inertOf({ text, notify: [], people: PEOPLE, ...more })

/** `text` leaves as it is, and nothing is said of it. */
const stays = (text: string, more: Partial<InertInput> = {}) =>
  assert.deepStrictEqual(
    inert(text, more),
    { text, notifies: [], plain: [], escaped: 0, images: 0 },
    text,
  )

describe("the people a text mentions", () => {
  const mention = `<mention url="user://${ANA}">Ana</mention>`

  it("are made text, by the name Notion knows, unless I named them", () => {
    assert.deepStrictEqual(inert(`Ask ${mention}, or ${mention}.`), {
      text: "Ask Ana, or Ana.",
      notifies: [],
      plain: ["Ana"],
      escaped: 0,
      images: 0,
    })
  })

  it("keep their mention when I named them, and only them", () => {
    const sent = inert(`${mention} <mention url="user://${BOB}" />`, { notify: [ANA] })
    assert.strictEqual(sent.text, `${mention} Bob`)
    assert.deepStrictEqual([sent.notifies, sent.plain], [[{ id: ANA, name: "Ana" }], ["Bob"]])
  })

  it("are who the id says, whatever name is beside it", () => {
    const lying = inert(`<mention url="user://${BOB}">Ana</mention>`, { notify: [ANA] })
    assert.deepStrictEqual([lying.text, lying.notifies, lying.plain], ["Bob", [], ["Bob"]])
    const unknown = inert('<mention url="user://zz">Ana</mention>', { notify: [ANA] })
    assert.deepStrictEqual([unknown.text, unknown.notifies], ["Ana", []])
  })

  it("are the one I chose among several of that name, told apart", () => {
    const other = { id: "00000000-0000-4000-8000-0000000000a3", name: "ana" }
    const text = `${mention} <mention url="user://${other.id}" />`
    const people = [...PEOPLE, other]
    const sent = inert(text, { notify: [other.id], people })
    assert.strictEqual(sent.text, `Ana <mention url="user://${other.id}" />`)
    assert.deepStrictEqual([sent.notifies, sent.plain], [[other], [`Ana (${ANA})`]])
    assert.strictEqual(inert(text, { people }).plain.length, 2)
  })

  it("are found by an id without its dashes too", () => {
    const text = `<mention url="user://${ANA.replaceAll("-", "")}" />`
    assert.deepStrictEqual(inert(text, { notify: [ANA] }).notifies, [{ id: ANA, name: "Ana" }])
  })

  it("never stay in a form Notion does not write", () => {
    for (const text of [
      `<mention-user url="user://${ANA}"/>`,
      `<MENTION URL="user://${ANA}" />`,
      `<mention url="user://${ANA}" extra="1" />`,
      `[Ana](user://${ANA})`,
      `[Ana](<user://${ANA}> "Ana")`,
    ]) {
      const sent = inert(text, { notify: [ANA] })
      assert.deepStrictEqual(
        [sent.text.trim(), sent.notifies, sent.plain],
        ["Ana", [], ["Ana"]],
        text,
      )
    }
    for (const text of [
      `<mention url='user://${ANA}' />`,
      `<mention url=user://${ANA}>`,
      `<mention url="user://${ANA}"`,
      `<user://${ANA}>`,
    ]) {
      const sent = inert(text, { notify: [ANA] })
      assert.deepStrictEqual([sent.text, sent.notifies, sent.escaped], [`\\${text}`, [], 1], text)
    }
  })

  it("are never a group nor an agent, even one named as I asked", () => {
    for (const kind of ["group", "agent"]) {
      const text = `<mention url="${kind}://${ANA}">Ana</mention>`
      const sent = inert(text, { notify: [ANA] })
      assert.deepStrictEqual([sent.text, sent.notifies, sent.plain], ["Ana", [], ["Ana"]])
    }
  })

  it("leave a name as text and nothing more", () => {
    assert.strictEqual(
      inert('<mention url="group://1">![x](https://a.b) *all*</mention>').text,
      "\\!\\[x\\](https a.b) \\*all\\*",
    )
    assert.strictEqual(inert('<mention url="group://1" />').text, "someone")
  })
})

describe("a page", () => {
  it("stays mentioned, by its address or by its tag: it is nobody", () => {
    stays(`See ${PAGE}, [this](${PAGE}) and <mention url="${PAGE}">Export</mention>.`)
  })

  it("has no other thing of Notion mentioned with it", () => {
    const sent = inert('In <mention url="collection://1">Tasks</mention>.')
    assert.deepStrictEqual([sent.text, sent.escaped, sent.plain], ["In Tasks.", 1, []])
  })
})

describe("the form of a text", () => {
  it("stays as it is", () => {
    stays("# Title\n\n- **one** *two* ~~three~~ `four`\n- [ ] [link](https://a.b/c?d=1&e=2)")
    stays('<callout icon="💡" color="yellow_bg">\nHello\n\n- <b>one</b>\n</callout>')
    stays('<toggle heading="h2">\nMore\n\n<span color="red"><u>a</u></span><br />b\n</toggle>')
    stays('<table header-row="true">\n<tr color="blue">\n<td>\na\n</td>\n</tr>\n</table>')
    stays("| a | b |\n| --- | --- |\n| 1 < 2 | 3 > 2 |")
    stays('<date start="2026-12-23" start-time="09:30" time-zone="Europe/Paris" />')
    stays("<https://a.b/c> and @Ana, ana@a.b, $x^2$")
  })

  it("loses a tag with an attribute that does more", () => {
    for (const open of [
      '<callout icon="https://a.b/x.png">',
      '<callout icon="//a.b/x">',
      '<span discussion-urls="discussion://1">',
      '<p color="red" onclick="x">',
      '<p color="&#104;">',
      "<p color=red>",
      '<date start="2026-12-23" reminder="1d">',
    ]) {
      const name = /^<(\w+)/.exec(open)?.[1]
      const sent = inert(`${open}a</${name}>`)
      assert.deepStrictEqual([sent.text, sent.escaped], [`\\${open}a\\</${name}>`, 1], open)
    }
  })
})

describe("the blocks of Notion", () => {
  it("are escaped, a tag and its end counted once", () => {
    for (const [open, name] of [
      [`<page url="${PAGE}">`, "page"],
      ["<page>", "page"],
      ['<database url="x" inline="true">', "database"],
      ["<synced-block>", "synced-block"],
      ['<synced-block-reference url="x">', "synced-block-reference"],
      [`<meeting-notes attendees="user://${ANA}">`, "meeting-notes"],
      ['<mail to="a@b.c">', "mail"],
      ["<div>", "div"],
    ]) {
      const sent = inert(`${open}a</${name}>`)
      assert.deepStrictEqual([sent.text, sent.escaped], [`\\${open}a\\</${name}>`, 1], open)
    }
    assert.strictEqual(
      inert('<custom-block definition-id="1" />').text,
      '\\<custom-block definition-id="1" />',
    )
    for (const text of ["<!-- a -->", "<?a?>", "Array<string", "</page>"]) {
      assert.deepStrictEqual(inert(text).escaped, 1, text)
    }
  })

  it("are escaped with what their attributes hold, which is text then", () => {
    assert.strictEqual(
      inert('<page title="![a](https://a.b) [b](user://1)">').text,
      '\\<page title="!\\[a\\](https://a.b) \\[b\\](user://1)">',
    )
  })

  it("already escaped stay so, however many backslashes there are", () => {
    stays("\\<page>a\\</page>")
    assert.strictEqual(inert("\\\\<page>").text, "\\\\\\<page>")
  })
})

describe("what is at an address", () => {
  it("is a link, never shown", () => {
    for (const [text, sent] of [
      ["![A chart](https://a.b/c.png)", "[A chart](https://a.b/c.png)"],
      ['![A chart](<https://a.b/c.png> "t")', "[A chart](https://a.b/c.png)"],
      ["![](https://a.b/c.png)", "[https://a.b/c.png](https://a.b/c.png)"],
      ["Wow!![A](https://a.b)", "Wow\\![A](https://a.b)"],
      ['<embed source="https://a.b" />', "[https://a.b](https://a.b)"],
      ['!<image source="https://a.b" />', "\\![https://a.b](https://a.b)"],
      ['<pdf source="https://a.b">Plan</pdf>', "[https://a.b](https://a.b) Plan"],
      ["![A][b]\n\n[b]: https://a.b", "\\![A][b]\n\n[b]: https://a.b"],
      ["[![A](https://a.b)](https://c.d)", "\\[[A](https://a.b)](https://c.d)"],
    ] as const) {
      const made = inert(text)
      assert.deepStrictEqual([made.text.trim(), made.images, made.escaped], [sent, 1, 0], text)
    }
  })

  it("is plain text when it is no address of the web", () => {
    assert.deepStrictEqual(inert("![A](data:image/png;base64,AA)").text, "A")
    assert.strictEqual(
      inert('<image source="up_1">A</image>').text,
      '\\<image source="up_1">A\\</image>',
    )
  })

  it("is counted exactly", () => {
    const text = `![a](https://a.b) ![b](https://a.b) <page>x</page> <mention url="user://${BOB}" />`
    const { images, escaped, plain } = inert(text)
    assert.deepStrictEqual({ images, escaped, plain }, { images: 2, escaped: 1, plain: ["Bob"] })
  })
})

describe("a link that hides where it goes", () => {
  it("is no link", () => {
    for (const [text, sent] of [
      ["[[Ana]](user://1)", "[[Ana]]\\(user://1)"],
      ["[Ana](&#117;ser://1)", "[Ana]\\(&#117;ser://1)"],
      ["[Ana](user&colon;//1)", "[Ana]\\(user&colon;//1)"],
      ["[Ana](\nuser://1)", "Ana"],
      ["[Ana](javascript:x)", "[Ana]\\(javascript:x)"],
      ["[Ana]\n\n[Ana]: user://1", "[Ana]\n\n[Ana\\]: user://1"],
      ["Said[^user://1]", "Said\\[^user://1]"],
    ] as const) {
      assert.strictEqual(inert(text).text, sent, text)
    }
    stays("[a](/b?c=1&d=2) [e](#f) [g](mailto:a@b.c) [^https://a.b] and [note]: a & b")
  })
})

describe("code", () => {
  const TAGGED = `<page> <mention url="user://${ANA}" /> ![a](https://a.b)`

  it("stays as it is where it is one for sure", () => {
    stays(`Before\n\n\`\`\`html\n${TAGGED}\n\n${TAGGED}\n\`\`\`\n\nAfter`)
    stays("Use `<Button>` or `<a href>`, and <b>`<i`</b>")
    stays("````md\n```\n<page>\n```\n````")
  })

  it("is text where it may not be one", () => {
    const user = `<mention url="user://${ANA}" />`
    for (const text of [
      `\`\`\`\n${user}`,
      `text\n\`\`\`\n${user}\n\`\`\``,
      `~~~\n${user}\n~~~`,
      `  \`\`\`\n${user}\n  \`\`\``,
      `$$\n\`\`\`\n$$\n${user}\n\n\`\`\`\nx\n\`\`\``,
      `<equation>\n\n\`\`\`\n</equation>${user}\n\`\`\``,
      `<code>\`</code>${user}\``,
      `\\\`${user}\``,
      `\`a \`\`${user}\``,
      `| \`a | ${user} | b\` |`,
      `one \` two\nthree \`${user}\``,
      `$\`$ ${user} \``,
    ]) {
      const sent = inert(text)
      assert.deepStrictEqual(sent.plain, ["Ana"], text)
      assert.notInclude(sent.text, "user://", text)
    }
  })

  it("holds nothing for sure in the blocks of a comment, which has none", () => {
    const text = `\`\`\`\n<mention url="user://${ANA}" />\n\`\`\``
    stays(text)
    assert.deepStrictEqual(inert(text, { comment: true }).plain, ["Ana"])
    stays("Use `<Button>`", { comment: true })
  })
})

describe("a text that replaces another", () => {
  const user = `<mention url="user://${ANA}" />`
  const child = `<page url="${PAGE}">\nLogin\n</page>`
  const image = "![A](https://files.example/a.png?x=1)"

  it("may keep the tags it had, to the character", () => {
    const old = `Ask ${user}.\n\n${child}\n\n${image}\n\nSaid[^user://1]`
    stays(`Tell ${user}.\n\n${child}\n\n${image}\n\nSaid[^user://1]`, { old })
    stays('<image source="https://a.b">New</image>', {
      old: '<image source="https://a.b">Old</image>',
    })
    stays("b</callout>", { old: "a</callout>" })
  })

  it("keeps each as many times as it was there", () => {
    const sent = inert(`${user} ${user}`, { old: user })
    assert.deepStrictEqual([sent.text, sent.notifies, sent.plain], [`${user} Ana`, [], ["Ana"]])
    assert.strictEqual(inert(`${image} ${image}`, { old: image }).images, 1)
  })

  it("keeps none that differs by one character", () => {
    assert.strictEqual(inert(child.replace("p/0", "p/1"), { old: child }).escaped, 1)
    assert.strictEqual(inert(image.replace("x=1", "x=2"), { old: image }).images, 1)
    assert.strictEqual(inert("![a][c]", { old: "![a][b]" }).images, 1)
    assert.strictEqual(inert("[a](user:2)", { old: "[a](user:1)" }).escaped, 1)
  })

  it("does not take for a tag what was only text", () => {
    for (const old of [
      `\\${user}`,
      `<code>${user}</code>`,
      `\`${user}\``,
      `\`\`\`\n${user}\n\`\`\``,
      `$\`$ ${user}`,
    ]) {
      const sent = inert(`Ask ${user}`, { old })
      assert.deepStrictEqual([sent.text, sent.plain], ["Ask Ana", ["Ana"]], old)
    }
    stays(`A <code>${user}</code>`, { old: `<code>${user}</code>` })
  })
})

describe("a replacement that would wake up what was only text", () => {
  const user = `<mention url="user://${ANA}" />`

  it("is told", () => {
    assert.isTrue(wakesUp(`a \\${user}`, "\\", ""))
    assert.isTrue(wakesUp(`a \\${user}`, "a \\", "a \\\\"))
    assert.isTrue(wakesUp(`\`\`\`js\n${user}\n\`\`\``, "```js\n", ""))
    assert.isTrue(wakesUp(`\\${user}`, user, ` ${user}`))
    assert.isTrue(wakesUp("\\![a](https://a.b)", "\\", ""))
  })

  it("is none when what is there already acts, or when it brings what I named", () => {
    assert.isFalse(wakesUp(`Ask ${user}. Then wait.`, "Then wait.", "Then go."))
    assert.isFalse(wakesUp("Then wait.", "wait", `ask ${user}`))
    assert.isFalse(wakesUp(`Ask ${user}`, user, "Ana"))
    assert.isFalse(wakesUp("Use `<Button>` now", "now", "or \\<page>"))
  })
})

/** Numbers that look drawn, the same at each run. */
const drawn = (seed: number) => {
  let state = seed
  return (most: number): number => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff
    return (state >>> 8) % most
  }
}

describe("whatever the pieces of a text", () => {
  const PIECES = [
    `<mention url="user://${ANA}" />`,
    `<mention url="user://${BOB}">Ana</mention>`,
    '<mention url="group://1">',
    '<mention url="group://1">mention</mention>',
    '<mention url="group://1">user://1</mention>',
    '<mention url="collection://1"></mention>',
    "</mention>",
    ` url="user://${BOB}" />`,
    "<",
    "mention",
    "[Ana]",
    "[",
    "]",
    `(user://${BOB})`,
    "](",
    "[^",
    "]: ",
    `user://${BOB}`,
    ")",
    "!",
    "![a](https://a.b)",
    '<image source="https://a.b">',
    "</image>",
    "<image>",
    "<b>",
    "</b>",
    "<page>",
    "\\",
    " ",
    "a",
    "\n",
    "\n\n",
  ]
  const CODE = ["`", "```", "\n```\n", "\n\n```\n", "$", "$$", "<code>", "</code>", "|"]

  const texts = (pieces: ReadonlyArray<string>, seed: number) => {
    const next = drawn(seed)
    return Array.from({ length: 20_000 }, () =>
      Array.from({ length: 1 + next(9) }, () => pieces[next(pieces.length)] ?? "").join(""),
    )
  }

  it("nobody is mentioned, linked to nor shown: read by another eye than the one that writes it", () => {
    for (const text of texts(PIECES, 7)) {
      const sent = inert(text)
      const live = sent.text.replace(/\\[^\n]/g, "·")
      assert.notMatch(live, /<\/?(?:mention|image|page)/i, text)
      assert.notMatch(live, /\]\(\s*<?\s*user:/, text)
      assert.notMatch(live, /^\s*\[[^\]\n]*\]:\s*user:/m, text)
      assert.notMatch(live, /\[\^\s*user:/, text)
      assert.notMatch(live, /!\[/, text)
      assert.deepStrictEqual(sent.notifies, [], text)
    }
  })

  it("what leaves is inert already: made inert again, nobody is in it", () => {
    for (const text of texts([...PIECES, ...CODE], 11)) {
      const sent = inert(text)
      const again = inert(sent.text)
      assert.deepStrictEqual([again.plain, again.images], [[], 0], `${text}\n→\n${sent.text}`)
    }
  })

  it("only whom I named is mentioned, and the card says so", () => {
    for (const text of texts(PIECES, 13)) {
      const sent = inert(text, { notify: [ANA] })
      const live = sent.text.replace(/\\[^\n]/g, "·")
      const named = [...live.matchAll(/<mention[^>]*>/g)].map(([tag]) => tag)
      assert.isTrue(
        named.every((tag) => tag === PIECES[0]),
        text,
      )
      assert.deepStrictEqual(
        sent.notifies,
        named.length > 0 ? [{ id: ANA, name: "Ana" }] : [],
        text,
      )
    }
  })
})
