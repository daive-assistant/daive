import { describe, expect, it } from "vitest"
import { hasImport, importEdit, type TextEdit } from "./tsImports.ts"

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
