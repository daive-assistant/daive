import { describe, expect, it } from "vitest"
import { importedNames } from "./importedNames.ts"

describe("importedNames", () => {
  it("reads the names of the named imports of a module, an alias by the name it renames", () => {
    const code = [
      'import { $, log } from "daive:core"',
      "import {",
      "  addLabels,",
      "  postComment as comment,",
      "  type MergeRequestRow,",
      '} from "daive:gitlab"',
      'import type { Thing } from "daive:gitlab"',
      'import { store } from "daive:gitlab"',
    ].join("\n")
    expect(importedNames(code, "daive:gitlab")).toEqual(["addLabels", "postComment", "store"])
    expect(importedNames(code, "daive:linear")).toEqual([])
  })

  it("reads what a namespace import is read for", () => {
    const code =
      'import * as gitlab from "daive:gitlab"\n\nawait gitlab.addLabels(null, {})\nawait gitlab .store.merge_request.rows()\nmygitlab.approve()\n'
    expect(importedNames(code, "daive:gitlab")).toEqual(["addLabels", "store"])
  })
})
