import { parsePatch } from "@daive/sdk/ui"
import { assert, describe, it } from "@effect/vitest"
import { patchOf } from "../src/server/domain/drift.ts"

/** The patch of what changed in a page, read by the SDK's own reader, which the server never imports. */

const TEXT = "## Decisions\n\nFirst line.\n\n- one\n- two\n\nLast line."
const lines = (before: string, now: string) =>
  parsePatch(patchOf(before, now)).map(({ lines }) =>
    lines.map(
      ({ kind, text }) => `${kind === "added" ? "+" : kind === "removed" ? "-" : " "}${text}`,
    ),
  )

describe("the lines that changed", () => {
  it("are shown with those around them, numbered without the blank ones", () => {
    const patch = patchOf(TEXT, TEXT.replace("- two", "- 2\n- three"))
    assert.strictEqual(
      patch,
      "@@ -2,4 +2,5 @@\n First line.\n - one\n-- two\n+- 2\n+- three\n Last line.".replace(
        "@@ -2,4 +2,5 @@\n",
        "@@ -1,5 +1,6 @@\n ## Decisions\n",
      ),
    )
    const [hunk] = parsePatch(patch)
    assert.deepStrictEqual(hunk?.lines[3], {
      kind: "removed",
      text: "- two",
      oldLine: 4,
      newLine: null,
    })
  })

  it("are cut in as many parts as they are far from each other", () => {
    const many = Array.from({ length: 30 }, (_, at) => `line ${at}`)
    const now = many.with(2, "two").with(25, "twenty-five")
    const parts = parsePatch(patchOf(many.join("\n\n"), now.join("\n\n")))
    assert.deepStrictEqual(
      parts.map(({ header }) => header),
      ["@@ -1,6 +1,6 @@", "@@ -23,7 +23,7 @@"],
    )
    assert.strictEqual(parts[1]?.lines.find(({ kind }) => kind === "added")?.newLine, 26)
  })

  it("are all of them from nothing, or to nothing", () => {
    assert.deepStrictEqual(lines("", "a\n\nb"), [["+a", "+b"]])
    assert.deepStrictEqual(lines("a\n\nb", ""), [["-a", "-b"]])
    assert.include(patchOf("", "a"), "@@ -0,0 +1,1 @@")
  })

  it("show what looks like a part of a patch as a line", () => {
    assert.deepStrictEqual(lines("@@ -1 +1 @@\n\na", "@@ -1 +1 @@\n\n+b"), [
      [" @@ -1 +1 @@", "-a", "++b"],
    ])
  })

  it("give back both texts, however they changed", () => {
    let state = 5
    const next = (most: number) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff
      return (state >>> 8) % most
    }
    const draw = () => Array.from({ length: next(12) }, () => "abcd"[next(4)] ?? "")
    for (let round = 0; round < 2000; round++) {
      const [before, now] = [draw(), draw()]
      const parts = parsePatch(patchOf(before.join("\n"), now.join("\n")))
      const rebuilt = [...before]
      for (const { lines } of parts.toReversed()) {
        const first = lines.find(({ oldLine }) => oldLine !== null)?.oldLine ?? 1
        const old = lines.filter(({ kind }) => kind !== "added").map(({ text }) => text)
        assert.deepStrictEqual(before.slice(first - 1, first - 1 + old.length), old)
        const added = lines.filter(({ kind }) => kind !== "removed").map(({ text }) => text)
        rebuilt.splice(first - 1, old.length, ...added)
      }
      assert.deepStrictEqual(rebuilt, now, `${before.join("")} → ${now.join("")}`)
    }
  })

  it("are as few as they can be", () => {
    const [part = []] = lines("a\nb\nc\na\nb\nb\na", "c\nb\na\nb\na\nc")
    assert.lengthOf(
      part.filter((line) => !line.startsWith(" ")),
      5,
    )
  })

  it("are found in a very long page, changed whole or not", () => {
    const long = Array.from({ length: 20_000 }, (_, at) => `line ${at}`)
    assert.deepStrictEqual(
      lines(long.join("\n"), long.with(10_000, "new").join("\n"))[0]?.length,
      8,
    )
    const whole = lines(long.join("\n"), long.map((line) => `${line}!`).join("\n"))
    assert.lengthOf(whole[0] ?? [], 40_000)
  })
})
