import { AUTO, literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { emptyScriptFile, type ScriptFile, writesOf } from "../../shared/script.ts"
import { permissionsOfScript, withPermissions } from "./permissions.ts"

const fn = (id: string, effect: "read" | "write" = "write") => ({
  id,
  effect,
  label: literal(id),
  plugin: id.split(".")[0] ?? "",
})

const FUNCTIONS = [
  fn("gitlab.add_labels"),
  fn("gitlab.post_comment"),
  fn("gitlab.play_job"),
  fn("gitlab.get_diff", "read"),
]

const FILE: ScriptFile = { ...emptyScriptFile(), writes: ["gitlab.add_labels"] }

const valuesOf = (script: Parameters<typeof permissionsOfScript>[0]) =>
  permissionsOfScript(script, FUNCTIONS).map((one) => [one.id, one.value])

describe("the permissions of a script", () => {
  it("are the writes it declares and those its code imports, never a read", () => {
    assert.deepStrictEqual(
      valuesOf({ file: FILE, uses: ["gitlab.addLabels", "gitlab.postComment", "gitlab.getDiff"] }),
      [
        ["gitlab.add_labels", "auto"],
        ["gitlab.post_comment", "ask"],
      ],
    )
    assert.deepStrictEqual(valuesOf({ file: emptyScriptFile() }), [])
  })

  it("are kept in the writes of its file", () => {
    const next = withPermissions(FILE, { "gitlab.post_comment": AUTO, "gitlab.add_labels": "ask" })
    assert.deepStrictEqual(writesOf(next), ["gitlab.post_comment"])
  })
})
