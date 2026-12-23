import { describe, expect, it } from "@effect/vitest"
import { diffOf, pathsInputOf } from "./diff.ts"
import type { RestDiffs } from "./rest.ts"

const LIMITS = { files: 200, text: 100_000 }

const file = (path: string, more: Partial<RestDiffs[number]> = {}): RestDiffs[number] => ({
  old_path: path,
  new_path: path,
  diff: "@@ -1 +1 @@\n-old\n+new\n",
  ...more,
})

const read = (
  items: RestDiffs,
  {
    paths = [],
    limits = LIMITS,
    truncated = false,
  }: {
    readonly paths?: ReadonlyArray<string>
    readonly limits?: typeof LIMITS
    readonly truncated?: boolean
  } = {},
) => diffOf({ items, truncated }, paths, limits)

describe("the diff of a merge request", () => {
  it("is one text as git writes it, whatever happened to a file", () => {
    const found = read([
      file("a.ts"),
      file("new.sh", { new_file: true, b_mode: "100755", diff: "@@ -0,0 +1 @@\n+hello" }),
      file("gone.ts", { deleted_file: true, a_mode: "100644", diff: "@@ -1 +0,0 @@\n-bye\n" }),
      file("to.ts", { old_path: "from.ts", renamed_file: true, diff: "" }),
      file("logo.png", { diff: "" }),
    ])
    expect(found.text).toBe(
      [
        "diff --git a/a.ts b/a.ts",
        "--- a/a.ts",
        "+++ b/a.ts",
        "@@ -1 +1 @@",
        "-old",
        "+new",
        "diff --git a/new.sh b/new.sh",
        "new file mode 100755",
        "--- /dev/null",
        "+++ b/new.sh",
        "@@ -0,0 +1 @@",
        "+hello",
        "diff --git a/gone.ts b/gone.ts",
        "deleted file mode 100644",
        "--- a/gone.ts",
        "+++ /dev/null",
        "@@ -1 +0,0 @@",
        "-bye",
        "diff --git a/from.ts b/to.ts",
        "rename from from.ts",
        "rename to to.ts",
        "diff --git a/logo.png b/logo.png",
        "",
      ].join("\n"),
    )
    expect(found.files.map((one) => [one.path, one.oldPath, one.change])).toEqual([
      ["a.ts", null, "modified"],
      ["new.sh", null, "added"],
      ["gone.ts", null, "deleted"],
      ["to.ts", "from.ts", "renamed"],
      ["logo.png", null, "modified"],
    ])
    expect(found.files[0]).toMatchObject({ additions: 1, deletions: 1 })
    expect(found.cut).toBe(false)
  })

  it("says what GitLab leaves out for its size, never as an empty diff", () => {
    const found = read([
      file("huge.json", { too_large: true, diff: "" }),
      file("big.json", { collapsed: true, diff: "" }),
      file("a.ts"),
    ])
    expect(found.files.map((one) => [one.diff === null, one.additions])).toEqual([
      [true, null],
      [true, null],
      [false, 1],
    ])
    expect(found.text).not.toContain("huge.json")
    expect(found.cut).toBe(true)
  })

  it("leaves out the hunks that do not fit, and still gives the next files", () => {
    const small = read([file("b.ts")]).text.length
    const found = read([file("lock", { diff: `+${"x".repeat(500)}` }), file("b.ts")], {
      limits: { files: 200, text: small },
    })
    expect(found.files.map((one) => one.diff === null)).toEqual([true, false])
    // Its size is still told.
    expect(found.files[0]?.additions).toBe(1)
    expect(found.text.length).toBe(small)
    expect(found.cut).toBe(true)
  })

  it("is cut past its files, or when GitLab holds more than was read", () => {
    const many = read([file("a.ts"), file("b.ts")], { limits: { files: 1, text: 1_000 } })
    expect(many.files.map((one) => one.path)).toEqual(["a.ts"])
    expect(many.cut).toBe(true)
    expect(read([file("a.ts")], { truncated: true }).cut).toBe(true)
  })

  it("keeps the files asked, or those under a folder, by either of their names", () => {
    const items = [
      file("src/api/a.ts"),
      file("src/api-old/b.ts"),
      file("lib/c.ts", { old_path: "src/api/c.ts", renamed_file: true }),
      file("README.md"),
    ]
    const paths = (wanted: ReadonlyArray<string>) =>
      read(items, { paths: wanted }).files.map((one) => one.path)
    expect(paths(["src/api"])).toEqual(["src/api/a.ts", "lib/c.ts"])
    expect(paths(["README.md"])).toEqual(["README.md"])
    expect(paths(["nowhere"])).toEqual([])
    expect(pathsInputOf(["./src/api/", " ", "/README.md", ".github"])).toEqual([
      "src/api",
      "README.md",
      ".github",
    ])
    expect(pathsInputOf(null)).toEqual([])
  })
})
