import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import type { ScriptInfo } from "../../shared/script.ts"
import { emptyFile } from "./draft.ts"
import {
  complexTypeOf,
  FLASH_MS,
  filterCounts,
  flashes,
  kindsOf,
  matchesQuery,
  simpleTypeOf,
  targetOnlyKinds,
  visibleScripts,
} from "./list.ts"

const script = (name: string, patch: Partial<ScriptInfo["file"]> = {}, issues = 0): ScriptInfo => ({
  name,
  file: { ...emptyFile(), description: `The ${name} script.`, ...patch },
  digest: name,
  issues: Array.from({ length: issues }, () => ({ code: "scripts.issue.noProgram" })),
})

describe("the list", () => {
  const scripts = [
    script("rebase", { bindings: [{ kind: "workspace.worktree" }], title: "Resume the rebase" }),
    script("count-todos", {
      outputs: [{ name: "count", type: "number", label: literal("n"), description: "" }],
    }),
    script("ready-for-review", { bindings: [{ kind: "gitlab.merge_request" }] }, 2),
  ]

  it("finds by name, title, description and outputs, without accents", () => {
    assert.isTrue(matchesQuery(scripts[0] as ScriptInfo, "résumé"))
    assert.isTrue(matchesQuery(scripts[1] as ScriptInfo, "count todos"))
    assert.isTrue(matchesQuery(scripts[1] as ScriptInfo, "count"))
    assert.isTrue(matchesQuery(scripts[1] as ScriptInfo, "  "))
    assert.isFalse(matchesQuery(scripts[1] as ScriptInfo, "merge"))
  })

  it("filters by kind and by problems, sorted by name", () => {
    assert.deepStrictEqual(
      visibleScripts(scripts, "", { _tag: "All" }).map((one) => one.name),
      ["count-todos", "ready-for-review", "rebase"],
    )
    assert.deepStrictEqual(
      visibleScripts(scripts, "", { _tag: "Problems" }).map((one) => one.name),
      ["ready-for-review"],
    )
    assert.deepStrictEqual(
      visibleScripts(scripts, "", { _tag: "Kind", kind: "workspace.worktree" }).map(
        (one) => one.name,
      ),
      ["rebase"],
    )
    assert.deepStrictEqual(kindsOf(scripts), ["workspace.worktree", "gitlab.merge_request"])
  })

  it("counts what each filter keeps", () => {
    assert.deepStrictEqual(filterCounts(scripts), {
      all: 3,
      kinds: [
        { kind: "workspace.worktree", count: 1 },
        { kind: "gitlab.merge_request", count: 1 },
      ],
      problems: 1,
    })
  })

  it("lights the row just saved for a moment, and only it", () => {
    const saved = { name: "rebase", at: 1000 }
    assert.isTrue(flashes(saved, "rebase", 1000 + FLASH_MS - 1))
    assert.isFalse(flashes(saved, "rebase", 1000 + FLASH_MS))
    assert.isFalse(flashes(saved, "count-todos", 1000))
    assert.isFalse(flashes(null, "rebase", 1000))
  })

  it("knows a script that launches from a target only, not by hand", () => {
    assert.deepStrictEqual(targetOnlyKinds(scripts[2] as ScriptInfo), ["gitlab.merge_request"])
    assert.isNull(targetOnlyKinds(scripts[1] as ScriptInfo))
    assert.isNull(
      targetOnlyKinds(
        script("both", { bindings: [{ kind: "gitlab.merge_request" }, { kind: "workspace" }] }),
      ),
    )
  })
})

describe("the types the editor offers", () => {
  it("offers the simple types only", () => {
    assert.strictEqual(simpleTypeOf("number"), "number")
    assert.strictEqual(simpleTypeOf("file"), null)
    assert.strictEqual(simpleTypeOf({ choice: ["a"] }), null)
  })

  it("names the others by their shape", () => {
    assert.isNull(complexTypeOf("string"))
    assert.strictEqual(complexTypeOf({ choice: ["a"] }), "choice")
    assert.strictEqual(complexTypeOf({ target: "gitlab.merge_request" }), "target")
    assert.strictEqual(complexTypeOf({ list: "string" }), "list")
    assert.strictEqual(complexTypeOf({ record: { a: "string" } }), "record")
  })
})
