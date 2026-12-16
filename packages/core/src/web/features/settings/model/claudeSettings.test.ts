import { assert, describe, it } from "@effect/vitest"
import {
  CLAUDE_DEFAULT,
  choicesWith,
  documentText,
  editedDocumentOf,
  envChange,
  envDirty,
  envProblemOf,
  envRowsOf,
  permissionsOf,
  permissionsPatch,
  visibleRowsOf,
} from "./claudeSettings.ts"

describe("a select", () => {
  it("offers the saved value even when it is none of the known ones", () => {
    assert.deepStrictEqual(choicesWith("opus", ["opus", "sonnet"]), [
      CLAUDE_DEFAULT,
      "opus",
      "sonnet",
    ])
    assert.deepStrictEqual(choicesWith("claude-x-1", ["opus"]), [
      CLAUDE_DEFAULT,
      "opus",
      "claude-x-1",
    ])
  })
})

describe("permissions", () => {
  const document = {
    permissions: { allow: ["Bash(ls)"], defaultMode: "plan", additionalDirectories: ["/tmp"] },
  }

  it("reads the lists and the mode", () => {
    assert.deepStrictEqual(permissionsOf(document), {
      defaultMode: "plan",
      allow: ["Bash(ls)"],
      ask: [],
      deny: [],
    })
    assert.strictEqual(permissionsOf({}).defaultMode, CLAUDE_DEFAULT)
  })

  it("patches the lists and the mode, keeping the other keys", () => {
    assert.deepStrictEqual(
      permissionsPatch(document, { allow: [], deny: ["Read(.env)"], defaultMode: CLAUDE_DEFAULT }),
      { permissions: { additionalDirectories: ["/tmp"], deny: ["Read(.env)"] } },
    )
  })

  it("removes a permissions left empty", () => {
    assert.deepStrictEqual(permissionsPatch({ permissions: { allow: ["x"] } }, { allow: [] }), {
      permissions: null,
    })
  })
})

describe("env", () => {
  it("reads the visible variables in the file's order", () => {
    assert.deepStrictEqual(envRowsOf({ env: { B: "2", A: "1" } }), [
      { name: "B", value: "2" },
      { name: "A", value: "1" },
    ])
    assert.deepStrictEqual(envRowsOf({}), [])
  })

  it("sends a new variable whose name looks secret apart", () => {
    assert.deepStrictEqual(
      envChange([
        { name: " DEBUG ", value: "1" },
        { name: "MY_API_KEY", value: "abc" },
      ]),
      { patch: { env: { DEBUG: "1" } }, secrets: { MY_API_KEY: "abc" } },
    )
    assert.deepStrictEqual(envChange([]), { patch: { env: null }, secrets: {} })
  })

  it("finds a wrong name or a name given twice, the hidden ones included", () => {
    assert.deepStrictEqual(envProblemOf([{ name: "1X", value: "" }], []), {
      _tag: "badName",
      name: "1X",
    })
    assert.deepStrictEqual(envProblemOf([{ name: "TOKEN", value: "" }], ["TOKEN"]), {
      _tag: "twice",
      name: "TOKEN",
    })
    assert.isNull(envProblemOf([{ name: "A_1", value: "" }], []))
  })

  it("keeps, once saved, the rows the file shows", () => {
    assert.deepStrictEqual(
      visibleRowsOf([
        { name: " A ", value: "1" },
        { name: "MY_TOKEN", value: "x" },
      ]),
      [{ name: "A", value: "1" }],
    )
  })

  it("says whether the rows changed", () => {
    const saved = [{ name: "A", value: "1" }]
    assert.isFalse(envDirty([{ name: "A", value: "1" }], saved))
    assert.isTrue(envDirty([{ name: "A", value: "2" }], saved))
    assert.isTrue(envDirty([], saved))
  })
})

describe("the JSON editor", () => {
  it("reads a document, and says where a text fails", () => {
    assert.deepStrictEqual(editedDocumentOf(documentText({ a: 1 })), {
      _tag: "Document",
      document: { a: 1 },
    })
    assert.deepStrictEqual(editedDocumentOf(""), { _tag: "Document", document: {} })
    assert.deepStrictEqual(editedDocumentOf("[]"), { _tag: "NotObject" })
    const broken = editedDocumentOf('{\n  "a": 1,\n}')
    assert.strictEqual(broken._tag, "NotJson")
  })
})
