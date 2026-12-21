import type { Session } from "@daive/sdk/contracts"
import { assert, describe, expect, it } from "@effect/vitest"
import {
  availableSidesOf,
  baseNameOf,
  FIND_MAX,
  fileOfCall,
  fileSidesOf,
  findOf,
  firstSideWidthOf,
  OVERVIEW_SIDE,
  openSideOf,
  parseOpenSides,
  SIDE_MAX,
  SIDE_MIN,
  SIDE_WIDTH,
  sideCloseKeysOf,
  sideOpenOfCall,
  sidePaneOf,
  sideShortcutOf,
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

describe("findOf", () => {
  it("is the new_string of an Edit, and how many of its first lines the old_string has too", () => {
    assert.deepStrictEqual(
      findOf("Edit", { file_path: "/r/a.ts", old_string: "a\nb\nc", new_string: "a\nb\nX\nc" }),
      { text: "a\nb\nX\nc", offset: 2 },
    )
    assert.deepStrictEqual(findOf("Edit", { old_string: "a", new_string: "b" }), {
      text: "b",
      offset: 0,
    })
    assert.deepStrictEqual(findOf("Edit", { old_string: "", new_string: "a\nb" }), {
      text: "a\nb",
      offset: 0,
    })
    assert.deepStrictEqual(findOf("Edit", { new_string: "a\nb" }), { text: "a\nb", offset: 0 })
  })

  it("reads lines the same under CRLF, and stays inside the text when nothing changed", () => {
    assert.deepStrictEqual(findOf("Edit", { old_string: "a\r\nb", new_string: "a\nb\nc" }), {
      text: "a\nb\nc",
      offset: 2,
    })
    assert.deepStrictEqual(findOf("Edit", { old_string: "a\nb", new_string: "a\nb" }), {
      text: "a\nb",
      offset: 1,
    })
  })

  it("takes the first part of a MultiEdit", () => {
    assert.deepStrictEqual(
      findOf("MultiEdit", {
        file_path: "/r/a.ts",
        edits: [
          { old_string: "x\ny", new_string: "x\nz" },
          { old_string: "p", new_string: "q" },
        ],
      }),
      { text: "x\nz", offset: 1 },
    )
    assert.isNull(findOf("MultiEdit", { edits: [] }))
    assert.isNull(findOf("MultiEdit", { edits: [null] }))
    assert.isNull(findOf("MultiEdit", { edits: "no" }))
  })

  it("cuts a long new_string on a line end, at 2 000 characters", () => {
    const line = `${"x".repeat(99)}\n`
    const long = line.repeat(30)
    const found = findOf("Edit", { old_string: "", new_string: long })
    assert.isNotNull(found)
    assert.isAtMost(found?.text.length ?? 0, FIND_MAX)
    assert.strictEqual(found?.text, line.repeat(19) + "x".repeat(99))
    const oneLine = findOf("Edit", { old_string: "", new_string: "y".repeat(5_000) })
    assert.strictEqual(oneLine?.text.length, FIND_MAX)
    const exact = "z".repeat(FIND_MAX)
    assert.strictEqual(findOf("Edit", { new_string: exact })?.text, exact)
  })

  it("is null for any other tool, an input it cannot read, or an edit that wrote nothing", () => {
    assert.isNull(findOf("Write", { file_path: "/r/a", content: "a" }))
    assert.isNull(findOf("Read", { file_path: "/r/a" }))
    assert.isNull(findOf("Bash", { new_string: "a" }))
    assert.isNull(findOf("Edit", { old_string: "a" }))
    assert.isNull(findOf("Edit", { new_string: 3 }))
    assert.isNull(findOf("Edit", { old_string: "a", new_string: "" }))
    assert.isNull(findOf("Edit", null))
    assert.isNull(findOf("Edit", "x"))
    assert.isNull(findOf("Edit", [1]))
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
    expect(
      sideOpenOfCall("Edit", { file_path: "/w/a.ts", old_string: "a", new_string: "b" }, "toolu_3"),
    ).toEqual({ path: "/w/a.ts", toolUse: "toolu_3", find: { text: "b", offset: 0 } })
    expect(sideOpenOfCall("Read", { file_path: "/w/a.ts" }, "toolu_4")).toEqual({
      path: "/w/a.ts",
      toolUse: "toolu_4",
    })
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

describe("sideShortcutOf", () => {
  it("opens a closed side, without asking its focus", () => {
    let asked = 0
    const focus = () => {
      asked++
      return true
    }
    expect(sideShortcutOf(false, focus)).toBe("open")
    expect(sideShortcutOf(false, undefined)).toBe("open")
    expect(asked).toBe(0)
  })

  it("asks an open side for the focus, and leaves it open when it took it", () => {
    let asked = 0
    expect(
      sideShortcutOf(true, () => {
        asked++
        return true
      }),
    ).toBe("focus")
    expect(asked).toBe(1)
  })

  it("closes an open side that keeps no focus, has no focus, or fails", () => {
    expect(sideShortcutOf(true, () => false)).toBe("close")
    expect(sideShortcutOf(true, undefined)).toBe("close")
    const reported: Array<unknown> = []
    expect(
      sideShortcutOf(
        true,
        () => {
          throw new Error("no frame")
        },
        (error) => reported.push(error),
      ),
    ).toBe("close")
    expect(reported).toHaveLength(1)
  })
})

describe("sideCloseKeysOf", () => {
  it("registers a side's closeShortcut while it is open, so the key closes it", () => {
    expect(sideCloseKeysOf(true, ["mod+shift+e"])).toEqual(["mod+shift+e"])
  })

  it("registers no key while the side is closed, nor for a side without one", () => {
    expect(sideCloseKeysOf(false, ["mod+shift+e"])).toEqual([])
    expect(sideCloseKeysOf(true, undefined)).toEqual([])
    expect(sideCloseKeysOf(false, undefined)).toEqual([])
  })
})

describe("the width of a side", () => {
  it("starts at the side's fraction of the split, within the side's bounds", () => {
    expect(firstSideWidthOf(0.55, 2000)).toBe(1100)
    expect(firstSideWidthOf(0.55, 3000)).toBe(SIDE_MAX)
    expect(firstSideWidthOf(0.1, 1000)).toBe(SIDE_MIN)
  })

  it("starts at the core's width without one, with one that is no fraction, or unmeasured", () => {
    expect(firstSideWidthOf(undefined, 2000)).toBe(SIDE_WIDTH)
    expect(firstSideWidthOf(0, 2000)).toBe(SIDE_WIDTH)
    expect(firstSideWidthOf(1.5, 2000)).toBe(SIDE_WIDTH)
    expect(firstSideWidthOf(Number.NaN, 2000)).toBe(SIDE_WIDTH)
    expect(firstSideWidthOf(0.55, null)).toBe(SIDE_WIDTH)
    expect(firstSideWidthOf(0.55, 0)).toBe(SIDE_WIDTH)
  })

  it("is kept per plugin's side, the core's sides sharing theirs", () => {
    expect(sidePaneOf("vscode")).toBe("side:vscode")
    expect(sidePaneOf("acme.log")).toBe("side:acme.log")
    expect(sidePaneOf("vscode")).not.toBe(sidePaneOf("acme.log"))
    expect(sidePaneOf(null)).toBe("side")
  })
})
