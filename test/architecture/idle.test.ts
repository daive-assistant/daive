import { assert, describe, it } from "@effect/vitest"
import { filesJudged, foldersJudged, idleRules, topsJudged } from "./idle.ts"
import type { Source } from "./scan.ts"

const file = (path: string): Source => ({ path, text: "" })

describe("idleRules", () => {
  it("lets a rule that judged something go by", () => {
    assert.deepStrictEqual(idleRules([{ rule: "a rule (apps/a/src)", count: 3 }]), [])
  })

  it("names the rule that judged nothing", () => {
    const [message, ...others] = idleRules([
      { rule: "a rule (apps/a/src)", count: 3 },
      { rule: "another rule (apps/gone/src)", count: 0 },
    ])
    assert.deepStrictEqual(others, [])
    assert.match(message ?? "", /^another rule \(apps\/gone\/src\): judged nothing/)
  })

  it("exempts only what the table says is absent, and not once it is there", () => {
    assert.deepStrictEqual(idleRules([{ rule: "a rule", count: 0, absent: "not built yet" }]), [])
    assert.match(
      idleRules([{ rule: "a rule", count: 2, absent: "not built yet" }])[0] ?? "",
      /^a rule: said absent \(not built yet\) but judged 2/,
    )
  })
})

describe("foldersJudged", () => {
  const sources = [file("apps/a/src/x.ts"), file("apps/a/src/deep/y.ts"), file("apps/ab/src/z.ts")]

  it("counts the sources of each folder, and of no folder that only starts like it", () => {
    assert.deepStrictEqual(foldersJudged("a rule", ["apps/a/src", "apps/ab/src"], sources), [
      { rule: "a rule: apps/a/src", count: 2 },
      { rule: "a rule: apps/ab/src", count: 1 },
    ])
  })

  it("fails a folder that does not exist", () => {
    assert.match(
      idleRules(foldersJudged("a rule", ["apps/a/src", "apps/gone/src"], sources))[0] ?? "",
      /^a rule: apps\/gone\/src: judged nothing/,
    )
  })

  it("takes the table's word for a folder said absent, in the list it reads only", () => {
    const absent = { "apps/gone/src": "this app has no code" }
    assert.deepStrictEqual(
      idleRules(foldersJudged("a rule", ["apps/a/src", "apps/gone/src"], sources, absent)),
      [],
    )
    assert.match(
      idleRules(foldersJudged("a rule", ["apps/a/src"], sources, absent))[0] ?? "",
      /apps\/gone\/src, said absent, which it does not read/,
    )
    assert.match(
      idleRules(foldersJudged("a rule", ["apps/a/src"], sources, { "apps/a/src": "none" }))[0] ??
        "",
      /said absent \(none\) but judged 2/,
    )
  })
})

describe("topsJudged", () => {
  const folders = ["apps/a/src", "apps/b/src", "packages/c/src"]

  it("counts the folders a table reads under each top, and under no top that only starts like it", () => {
    assert.deepStrictEqual(topsJudged("a table", ["apps", "app", "packages"], folders), [
      { rule: "a table: the workspace's apps/", count: 2 },
      { rule: "a table: the workspace's app/", count: 0 },
      { rule: "a table: the workspace's packages/", count: 1 },
    ])
  })

  it("fails a top the workspace has and the table does not read", () => {
    const [message, ...others] = idleRules(
      topsJudged("a table", ["apps", "packages", "examples"], folders),
    )
    assert.deepStrictEqual(others, [])
    assert.match(message ?? "", /^a table: the workspace's examples\/: judged nothing/)
  })

  it("takes the table's word for a top it leaves, unless it reads it or the workspace has none such", () => {
    const left = { examples: "data, not code" }
    assert.deepStrictEqual(
      idleRules(topsJudged("a table", ["apps", "packages", "examples"], folders, left)),
      [],
    )
    assert.match(
      idleRules(topsJudged("a table", ["apps", "packages"], folders, { apps: "none" }))[0] ?? "",
      /the workspace's apps\/: said absent \(none\) but judged 2/,
    )
    assert.match(
      idleRules(topsJudged("a table", ["apps", "packages"], folders, left))[0] ?? "",
      /examples\/, said left out, which is no top of the workspace/,
    )
  })
})

describe("filesJudged", () => {
  it("fails a file that is not among the sources", () => {
    const judged = filesJudged(
      "a rule names",
      ["apps/a/src/x.ts", "apps/a/src/gone.ts"],
      [file("apps/a/src/x.ts")],
    )
    assert.deepStrictEqual(judged, [
      { rule: "a rule names: apps/a/src/x.ts", count: 1 },
      { rule: "a rule names: apps/a/src/gone.ts", count: 0 },
    ])
    assert.match(idleRules(judged)[0] ?? "", /apps\/a\/src\/gone\.ts: judged nothing/)
  })
})
