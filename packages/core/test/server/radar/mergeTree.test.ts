import { describe, expect, it } from "vitest"
import {
  conflictedPaths,
  kindOf,
  parseMergeTree,
} from "../../../src/server/radar/domain/mergeTree.ts"

/** Outputs of `git merge-tree --write-tree -z --messages` (git 2.50.1), as captured. */
const z = (...fields: ReadonlyArray<string>) => fields.join("\0")

const TREE = "70c1e26a89812e462ad1b05fb1455a8a881232a2"

const CONTENT = z(
  TREE,
  "100644 587be6b4c3f93f93c489c0111bba5596147a26cb 1\tR.md",
  "100644 6d73530b039368038de76a0030416eb9ee853166 2\tR.md",
  "100644 ab8e74a6c9256baae946a1b84dc4d4a020f51cf8 3\tR.md",
  "100644 56db76ce64abda1ebaa4d6f31345bb3c85712a5d 2\tn.txt",
  "100644 81e3be46f86e1efc372d7b7671529b3ba903ce42 3\tn.txt",
  "",
  "1",
  "R.md",
  "Auto-merging",
  "Auto-merging R.md\n",
  "1",
  "R.md",
  "CONFLICT (contents)",
  "CONFLICT (content): Merge conflict in R.md\n",
  "1",
  "n.txt",
  "CONFLICT (contents)",
  "CONFLICT (add/add): Merge conflict in n.txt\n",
  "",
)

const MODIFY_DELETE = z(
  "a16e2ab72ccbfd8dbd61e10ddff31d357783b1a6",
  "100644 71ac1b5791204c80666ab1a4f9886b79e982739c 1\tf.txt",
  "100644 5c65a169300c31ad28b3ca2424bc1116f46e85b4 3\tf.txt",
  "",
  "1",
  "f.txt",
  "CONFLICT (modify/delete)",
  "CONFLICT (modify/delete): f.txt deleted in x and modified in y.  Version y of f.txt left in tree.\n",
  "",
)

const BINARY = z(
  "879621b3f322c448f162b395fa4f0240002a1934",
  "100644 1a62d5bbf640db7c4cc0a17d47b38160caa93aff 2\tb.bin",
  "100644 dad9cb65d231e1d62a6393bf4b3679f285566dd3 3\tb.bin",
  "",
  "1",
  "b.bin",
  "CONFLICT (binary)",
  "warning: Cannot merge binary files: b.bin (x vs. y)\n",
  "1",
  "b.bin",
  "CONFLICT (contents)",
  "CONFLICT (add/add): Merge conflict in b.bin\n",
  "",
)

const CLEAN = z(
  "4d444976d68ea89970f80e77afd54ab3432d0b18",
  "",
  "1",
  "f.txt",
  "Auto-merging",
  "Auto-merging f.txt\n",
  "",
)

const RENAME = z(
  "9b0b8c5e2f4c3f7f0c6c8d5f1a2b3c4d5e6f7a8b",
  "100644 71ac1b5791204c80666ab1a4f9886b79e982739c 1\told.txt",
  "100644 5c65a169300c31ad28b3ca2424bc1116f46e85b4 2\tnew-a.txt",
  "100644 5c65a169300c31ad28b3ca2424bc1116f46e85b4 3\tnew-b.txt",
  "",
  "3",
  "old.txt",
  "new-a.txt",
  "new-b.txt",
  "CONFLICT (rename/rename)",
  "CONFLICT (rename/rename): old.txt renamed to new-a.txt in x and to new-b.txt in y.\n",
  "",
)

const none = () => false

describe("the output of merge-tree", () => {
  it("reads a clean merge: its tree, no entry", () => {
    const output = parseMergeTree(CLEAN)
    expect(output?.tree).toBe("4d444976d68ea89970f80e77afd54ab3432d0b18")
    expect(output?.entries).toEqual([])
    expect(output?.messages.map((message) => message.type)).toEqual(["Auto-merging"])
  })

  it("reads the conflicted entries and the messages of each path", () => {
    const output = parseMergeTree(CONTENT)
    expect(output?.tree).toBe(TREE)
    expect(output?.entries.map((entry) => [entry.path, entry.stage])).toEqual([
      ["R.md", 1],
      ["R.md", 2],
      ["R.md", 3],
      ["n.txt", 2],
      ["n.txt", 3],
    ])
    const paths = output === null ? [] : conflictedPaths(output, none)
    expect(paths.map((path) => [path.path, [...path.stages]])).toEqual([
      ["R.md", [1, 2, 3]],
      ["n.txt", [2, 3]],
    ])
    expect(paths[1]?.types).toEqual(["CONFLICT (contents)"])
  })

  it("tells the kind from what is there, not from git's words", () => {
    const output = parseMergeTree(CONTENT)
    const [both, created] = output === null ? [] : conflictedPaths(output, none)
    expect(both && kindOf(both, true)).toBe("content")
    expect(created && kindOf(created, true)).toBe("addAdd")
    const deleted = parseMergeTree(MODIFY_DELETE)
    const [one] = deleted === null ? [] : conflictedPaths(deleted, none)
    expect(one && kindOf(one, false)).toBe("modifyDelete")
    const binary = parseMergeTree(BINARY)
    const [file] = binary === null ? [] : conflictedPaths(binary, none)
    expect(file && kindOf(file, false)).toBe("other")
    const renamed = parseMergeTree(RENAME)
    const kinds =
      renamed === null ? [] : conflictedPaths(renamed, none).map((path) => kindOf(path, false))
    expect(kinds).toEqual(["other", "other", "other"])
  })

  it("leaves out the paths ignored", () => {
    const output = parseMergeTree(CONTENT)
    const paths = output === null ? [] : conflictedPaths(output, (path) => path === "R.md")
    expect(paths.map((path) => path.path)).toEqual(["n.txt"])
  })

  it("reads no tree in a cut or foreign output", () => {
    expect(parseMergeTree("")).toBeNull()
    expect(parseMergeTree("fatal: not a tree")).toBeNull()
    // Cut in the middle of an entry: what it holds is no entry.
    expect(parseMergeTree(`${TREE}\u0000100644 587be6b4c3f93f93c489c`)).toBeNull()
  })
})
