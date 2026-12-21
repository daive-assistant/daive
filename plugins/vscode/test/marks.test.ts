import { describe, expect, it } from "@effect/vitest"
import {
  beforeTextOf,
  linesOfCall,
  linesOfText,
  type Mark,
  marksOf,
  writtenLinesOf,
} from "../src/runtime/marks.ts"
import type { WireEdit } from "../src/runtime/wire.ts"

/** A small generator of numbers, the same at each run: the properties are tried on many cases. */
const random = (seed: number) => {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    int: (from: number, to: number) => from + Math.floor(next() * (to - from + 1)),
    pick: <A>(all: ReadonlyArray<A>): A => all[Math.floor(next() * all.length)] as A,
  }
}

const CASES = 300

let made = 0
const edit = (fields: Partial<WireEdit> & Pick<WireEdit, "after">): WireEdit => {
  made++
  return {
    session: "s1",
    toolUse: `t${made}`,
    part: 0,
    seq: made,
    turn: 1,
    at: made,
    file: "/r/api/src/webhooks.ts",
    tool: "Edit",
    before: "",
    everywhere: false,
    created: false,
    why: { text: "The body is sent unsigned from one place.", said: "claude" },
    ...fields,
  }
}

const text = (lines: ReadonlyArray<string>) => (lines.length === 0 ? "" : `${lines.join("\n")}\n`)

/** A line of code, from a small pool: two of them are sometimes the same. */
const lineOf = (r: ReturnType<typeof random>) =>
  r.pick([
    `const value${r.int(0, 30)} = compute(${r.int(0, 30)})`,
    `  return post(receiver.url, body${r.int(0, 30)}, headers)`,
    "}",
    "",
    `export const name${r.int(0, 30)} = "webhook"`,
  ])

/** The lines of `marks` and the edit that holds each, from 1. */
const ownersOf = (marks: ReadonlyArray<Mark>) => {
  const owners = new Map<number, WireEdit>()
  for (const mark of marks)
    for (let line = mark.from; line <= mark.to; line++) owners.set(line, mark.edit)
  return owners
}

/** The lines `edit` wrote, as text. */
const writtenTextOf = (edit: WireEdit, known: string | null): ReadonlyArray<string> => {
  const after = linesOfText(edit.after)
  if (edit.tool === "Write" && edit.created) return after
  const before = edit.tool === "Write" ? linesOfText(known ?? "") : linesOfText(edit.before ?? "")
  const written = writtenLinesOf(before, after) ?? new Set<number>()
  return after.filter((_, index) => written.has(index))
}

/**
 * A file and the edits Claude made in it: each replaces a block of the file with new lines (some
 * kept), then I change the file at random (lines added, removed or rewritten).
 */
const scenarioOf = (seed: number) => {
  const r = random(seed)
  let lines: Array<string> = Array.from({ length: r.int(5, 30) }, () => lineOf(r))
  const edits: Array<WireEdit> = []
  for (let n = r.int(1, 4); n > 0; n--) {
    const from = r.int(0, Math.max(0, lines.length - 1))
    const to = Math.min(lines.length, from + r.int(1, 5))
    const before = lines.slice(from, to)
    const after = [
      ...before.filter(() => r.int(0, 2) === 0),
      ...Array.from({ length: r.int(1, 5) }, () => lineOf(r)),
    ]
    edits.push(edit({ before: text(before), after: text(after) }))
    lines = [...lines.slice(0, from), ...after, ...lines.slice(to)]
  }
  for (let n = r.int(0, 4); n > 0; n--) {
    const at = r.int(0, lines.length)
    const change = r.int(0, 2)
    if (change === 0) lines.splice(at, 0, lineOf(r))
    else if (change === 1) lines.splice(at, 1)
    else lines.splice(at, 1, lineOf(r))
  }
  return { text: text(lines), edits }
}

describe("marksOf: silent rather than wrong", () => {
  it("a marked line always holds a line its edit wrote", () => {
    for (let seed = 1; seed <= CASES; seed++) {
      const { text: now, edits } = scenarioOf(seed)
      const lines = linesOfText(now)
      for (const [line, owner] of ownersOf(marksOf(now, edits))) {
        const written = writtenTextOf(owner, null).map((one) => one.trimEnd())
        const held = (lines[line - 1] ?? "").trimEnd()
        expect(written.some((one) => held.includes(one))).toBe(true)
      }
    }
  })

  it("never marks a block found twice", () => {
    for (let seed = 1; seed <= CASES; seed++) {
      const r = random(seed)
      const after = Array.from(
        { length: r.int(1, 5) },
        () => `const twice${r.int(0, 99)} = ${seed}`,
      )
      const before = Array.from({ length: r.int(0, 3) }, () => lineOf(r))
      const around = () => Array.from({ length: r.int(0, 4) }, () => `// around ${r.int(0, 99)}`)
      const now = text([...around(), ...after, ...around(), ...after, ...around()])
      const twice = edit({ before: text(before), after: text(after) })
      expect(marksOf(now, [twice])).toEqual([])
    }
  })

  it("moves the marks down by as many lines as are added above them", () => {
    for (let seed = 1; seed <= CASES; seed++) {
      const r = random(seed)
      const { text: now, edits } = scenarioOf(seed)
      const marks = marksOf(now, edits)
      if (marks.length === 0) continue
      const added = Array.from({ length: r.int(1, 12) }, (_, n) => `// added above ${n}`)
      const moved = marksOf(text([...added, ...linesOfText(now)]), edits)
      expect(moved).toEqual(
        marks.map((mark) => ({
          ...mark,
          from: mark.from + added.length,
          to: mark.to + added.length,
        })),
      )
    }
  })

  it("marks one line at most of a Write that changed one line of what it replaced", () => {
    for (let seed = 1; seed <= CASES; seed++) {
      const r = random(seed)
      const first = Array.from(
        { length: r.int(1, 40) },
        (_, n) => `const line${n} = ${r.int(0, 9)}`,
      )
      const second = [...first]
      second[r.int(0, first.length - 1)] = `const changed = ${seed}`
      const created = edit({ tool: "Write", before: null, after: text(first), created: true })
      const replaced = edit({ tool: "Write", before: null, after: text(second) })
      const owned = [...ownersOf(marksOf(text(second), [created, replaced])).values()]
      expect(owned.filter((owner) => owner === replaced).length).toBeLessThanOrEqual(1)
    }
  })
})

describe("marksOf: the four rules", () => {
  const SIGN = edit({
    before: "  const headers = {}\n  return post(url, body, headers)\n",
    after:
      "  const headers = {}\n  const stamp = String(clock.now())\n  const mac = hmac(secret, stamp, body)\n  headers.signature = mac\n  return post(url, body, headers)\n",
    why: { text: "The body is sent unsigned from one place.", said: "claude" },
  })
  const FILE = [
    "export const send = async () => {",
    "  const body = JSON.stringify(event)",
    "  const headers = {}",
    "  const stamp = String(clock.now())",
    "  const mac = hmac(secret, stamp, body)",
    "  headers.signature = mac",
    "  return post(url, body, headers)",
    "}",
  ]

  it("marks the lines an edit wrote, not those it kept", () => {
    expect(marksOf(text(FILE), [SIGN]).map(({ from, to }) => [from, to])).toEqual([[4, 6]])
    expect(linesOfCall(marksOf(text(FILE), [SIGN]), SIGN.toolUse)).toEqual({ from: 4, to: 6 })
  })

  it("follows a block moved, by its runs of written lines", () => {
    const moved = [...FILE.slice(0, 2), "  // moved", "", "  return post(url, body, headers)"]
    const now = [
      ...Array.from({ length: 12 }, (_, n) => `// new ${n}`),
      ...moved.slice(0, 3),
      ...FILE.slice(3, 6),
      "}",
    ]
    expect(marksOf(text(now), [SIGN]).map(({ from, to }) => [from, to])).toEqual([[16, 18]])
  })

  it("forgets a line I rewrote, and keeps the others of the block", () => {
    const now = [...FILE]
    now[4] = "  const mac = sign(secret, stamp, body)"
    expect(marksOf(text(now), [SIGN]).map(({ from, to }) => [from, to])).toEqual([
      [4, 4],
      [6, 6],
    ])
  })

  it("marks every copy of a replace_all, and nothing of a Write with no content known", () => {
    const all = edit({ before: "old()", after: "fresh()", everywhere: true })
    expect(marksOf("fresh()\nx\nfresh()\n", [all]).map(({ from }) => from)).toEqual([1, 3])
    const write = edit({ tool: "Write", before: null, after: "a long line\nanother\n" })
    expect(marksOf("a long line\nanother\n", [write])).toEqual([])
  })

  it("marks what a Write created, the latest edit winning on a line", () => {
    const created = edit({
      tool: "Write",
      before: null,
      after: "const first = 1\ntwo\nconst third = 3\n",
      created: true,
    })
    const later = edit({ before: "two", after: "TWO" })
    const marks = marksOf("const first = 1\nTWO\nconst third = 3\n", [later, created])
    expect(marks.map(({ from, to, edit }) => [from, to, edit.toolUse])).toEqual([
      [1, 1, created.toolUse],
      [2, 2, later.toolUse],
      [3, 3, created.toolUse],
    ])
  })

  it("puts the edit's before back for its comparison, when its after is there once", () => {
    expect(beforeTextOf(text(FILE), SIGN)).toBe(
      text([...FILE.slice(0, 2), "  const headers = {}", "  return post(url, body, headers)", "}"]),
    )
    expect(beforeTextOf("nothing of it\n", SIGN)).toBeNull()
  })

  it("reads CRLF as LF", () => {
    expect(
      marksOf(text(FILE).replace(/\n/g, "\r\n"), [SIGN]).map(({ from, to }) => [from, to]),
    ).toEqual([[4, 6]])
  })
})
