import { describe, expect, it } from "vitest"
import { hasImport, importEdit, importedNames, type TextEdit } from "./tsImports.ts"

const apply = (code: string, edit: TextEdit | null) =>
  edit === null
    ? code
    : code.slice(0, edit.offset) + edit.text + code.slice(edit.offset + edit.length)

describe("importEdit", () => {
  it("adds a line at the top of a file without imports, a blank line after", () => {
    const code = "export default async function () {}\n"
    expect(apply(code, importEdit(code, "users", "daive:gitlab"))).toBe(
      'import { users } from "daive:gitlab"\n\nexport default async function () {}\n',
    )
  })

  it("merges into the import of the same module", () => {
    const code = 'import { mergeRequests } from "daive:gitlab"\n\nexport default 1\n'
    expect(apply(code, importEdit(code, "users", "daive:gitlab"))).toBe(
      'import { mergeRequests, users } from "daive:gitlab"\n\nexport default 1\n',
    )
  })

  it("writes a new line after the last import of another module", () => {
    const code = 'import { $ } from "daive:core"\nimport type { X } from "./x.ts"\n\nconst a = 1\n'
    expect(apply(code, importEdit(code, "issues", "daive:linear"))).toBe(
      'import { $ } from "daive:core"\nimport type { X } from "./x.ts"\nimport { issues } from "daive:linear"\n\nconst a = 1\n',
    )
  })

  it("does nothing when the name is there, named or as a namespace", () => {
    expect(importEdit('import { users } from "daive:gitlab"\n', "users", "daive:gitlab")).toBeNull()
    expect(hasImport('import { a as users } from "daive:gitlab"\n', "users", "daive:gitlab")).toBe(
      true,
    )
    expect(hasImport('import * as gitlab from "daive:gitlab"\n', "gitlab", "daive:gitlab")).toBe(
      true,
    )
    expect(hasImport('import { users } from "daive:linear"\n', "users", "daive:gitlab")).toBe(false)
  })

  it("follows a multi-line import", () => {
    const code = 'import {\n  a,\n  b,\n} from "x"\nconst c = 1\n'
    expect(apply(code, importEdit(code, "users", "daive:gitlab"))).toBe(
      'import {\n  a,\n  b,\n} from "x"\nimport { users } from "daive:gitlab"\nconst c = 1\n',
    )
  })
})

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
