import type { Session } from "@daive/sdk/contracts"
import { assert, describe, expect, it } from "@effect/vitest"
import {
  availableSidesOf,
  baseNameOf,
  fileOfCall,
  fileSidesOf,
  OVERVIEW_SIDE,
  openSideOf,
  parseOpenSides,
  sideOpenOfCall,
  sidesOf,
  splitsFor,
  taskOfSide,
  taskSideOf,
  withOpenSide,
} from "./sideModel.ts"

describe("parseOpenSides", () => {
  it("reads what was stored, and nothing wrong", () => {
    assert.deepStrictEqual(parseOpenSides('{"s1":"vscode","s2":"acme.x"}'), {
      s1: "vscode",
      s2: "acme.x",
    })
    assert.deepStrictEqual(parseOpenSides('{"s1":"vscode","s2":3,"s3":""}'), { s1: "vscode" })
  })

  it("starts from nothing when nothing sound is stored", () => {
    assert.deepStrictEqual(parseOpenSides(null), {})
    assert.deepStrictEqual(parseOpenSides("not json"), {})
    assert.deepStrictEqual(parseOpenSides("[1,2]"), {})
    assert.deepStrictEqual(parseOpenSides("42"), {})
  })
})

describe("withOpenSide", () => {
  it("sets a session's side and unsets it", () => {
    const one = withOpenSide({}, "s1", "vscode")
    assert.deepStrictEqual(one, { s1: "vscode" })
    assert.deepStrictEqual(withOpenSide(one, "s1", null), {})
    assert.deepStrictEqual(withOpenSide(one, "s2", null), { s1: "vscode" })
  })

  it("keeps the most recent sessions only, the one just set last", () => {
    const full = withOpenSide(withOpenSide({}, "a", "x", 2), "b", "x", 2)
    const next = withOpenSide(full, "c", "x", 2)
    assert.deepStrictEqual(Object.keys(next), ["b", "c"])
    assert.deepStrictEqual(Object.keys(withOpenSide(full, "a", "y", 2)), ["b", "a"])
  })
})

describe("openSideOf", () => {
  it("shows the side the session was left with while it still exists", () => {
    assert.strictEqual(openSideOf("vscode", ["vscode"]), "vscode")
    assert.strictEqual(openSideOf("vscode", []), null)
    assert.strictEqual(openSideOf(null, ["vscode"]), null)
  })

  it("opens the overview again whatever the plugins are, kept apart from their ids", () => {
    assert.strictEqual(openSideOf(OVERVIEW_SIDE, availableSidesOf([])), OVERVIEW_SIDE)
    assert.deepStrictEqual(availableSidesOf(["vscode"]), [OVERVIEW_SIDE, "vscode"])
    assert.include(OVERVIEW_SIDE, ":")
  })
})

describe("fileOfCall", () => {
  it("names the file of an edit, a write, a read and a notebook edit", () => {
    assert.strictEqual(fileOfCall("Edit", { file_path: "/r/a.ts", old_string: "a" }), "/r/a.ts")
    assert.strictEqual(fileOfCall("MultiEdit", { file_path: "/r/b.ts", edits: [] }), "/r/b.ts")
    assert.strictEqual(fileOfCall("Write", { file_path: "/r/c.md", content: "" }), "/r/c.md")
    assert.strictEqual(fileOfCall("Read", { file_path: "/r/d.json", offset: 3 }), "/r/d.json")
    assert.strictEqual(fileOfCall("NotebookEdit", { notebook_path: "/r/e.ipynb" }), "/r/e.ipynb")
  })

  it("names none for a tool without a file, or a call that gives none", () => {
    assert.strictEqual(fileOfCall("Bash", { command: "ls", file_path: "/x" }), null)
    assert.strictEqual(fileOfCall("Grep", { pattern: "a", path: "/r" }), null)
    assert.strictEqual(fileOfCall("Edit", { file_path: "  " }), null)
    assert.strictEqual(fileOfCall("Edit", { file_path: 3 }), null)
    assert.strictEqual(fileOfCall("Edit", null), null)
    assert.strictEqual(fileOfCall("Edit", "x"), null)
  })
})

describe("baseNameOf", () => {
  it("keeps the last segment", () => {
    assert.strictEqual(baseNameOf("/r/api/src/a.ts"), "a.ts")
    assert.strictEqual(baseNameOf("/r/api/"), "api")
    assert.strictEqual(baseNameOf("a.ts"), "a.ts")
  })
})

const side = (
  id: string,
  value: {
    readonly openFileLabel?: string
    readonly when?: (session: Session) => boolean
  } = {},
) => ({ plugin: id, value: { id, ...value } })

const session = (cwd: string) => ({ id: "s1", cwd }) as Session

describe("sidesOf", () => {
  it("keeps the sides that have no condition, and those whose condition accepts the session", () => {
    const always = side("always")
    const inApi = side("api", { when: (one) => one.cwd.endsWith("/api") })
    assert.deepStrictEqual(sidesOf([always, inApi], session("/r/api")), [always, inApi])
    assert.deepStrictEqual(sidesOf([always, inApi], session("/r/web")), [always])
  })
})

describe("fileSidesOf", () => {
  it("keeps the sides that said what to offer for a file", () => {
    const takes = side("takes", { openFileLabel: "Open in it" })
    assert.deepStrictEqual(fileSidesOf([side("plain"), takes]), [takes])
    assert.deepStrictEqual(fileSidesOf([]), [])
  })
})

describe("what a card asks a side to open", () => {
  it("names the file of the call, and the call", () => {
    expect(sideOpenOfCall("Edit", { file_path: "/w/a.ts" }, "toolu_1")).toEqual({
      path: "/w/a.ts",
      toolUse: "toolu_1",
    })
    expect(sideOpenOfCall("Bash", { command: "ls" }, "toolu_2")).toBeNull()
  })

  it("splits the page unless the side handled it, or when it fails", () => {
    const told: Array<unknown> = []
    expect(splitsFor(undefined, null)).toBe(true)
    expect(splitsFor(() => "split", null)).toBe(true)
    expect(splitsFor(() => "handled", null)).toBe(false)
    expect(
      splitsFor(
        () => {
          throw new Error("no window")
        },
        null,
        (error) => told.push(error),
      ),
    ).toBe(true)
    expect(told).toHaveLength(1)
  })
})

describe("taskOfSide", () => {
  it("reads the task of a task's side, and nothing of another", () => {
    assert.strictEqual(taskOfSide(taskSideOf("t1")), "t1")
    assert.strictEqual(taskOfSide("task:"), null)
    assert.strictEqual(taskOfSide(OVERVIEW_SIDE), null)
    assert.strictEqual(taskOfSide("vscode"), null)
    assert.strictEqual(taskOfSide(null), null)
  })
})
