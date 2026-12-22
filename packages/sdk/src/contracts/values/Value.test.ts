import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { CatalogRegistry } from "../../i18n/index.ts"
import { coreCatalogs } from "../index.ts"
import { assignable, FieldType } from "./FieldType.ts"
import { issueText } from "./Issue.ts"
import {
  base64Bytes,
  checkValue,
  coerceOutput,
  envValueOf,
  FILE_LIMITS,
  textOf,
  VALUE_LIMITS,
  type Value,
  valueIssues,
} from "./Value.ts"

const ref = { kind: "forge.merge_request", id: "gid://1", label: "team/api!42" }

/** The issue's code, after checking that its sentence renders. */
const codeOf = (issue: ReturnType<typeof checkValue>): string | null => {
  if (issue === null) return null
  const unknown: Array<string> = []
  const registry = new CatalogRegistry({ warn: (message) => unknown.push(message) })
  for (const catalog of coreCatalogs) registry.register(catalog)
  registry.render(issueText(issue), "en")
  assert.deepStrictEqual(unknown, [])
  return issue.at === undefined ? issue.code : `${issue.code}@${issue.at}`
}

describe("checkValue", () => {
  it("never checks null: none is decided by required", () => {
    assert.strictEqual(checkValue("number", null), null)
    assert.strictEqual(checkValue({ list: "string" }, null), null)
  })

  it("checks text types", () => {
    assert.strictEqual(codeOf(checkValue("string", "some text")), null)
    assert.strictEqual(codeOf(checkValue("markdown", 3)), "core.value.notText")
    assert.strictEqual(
      codeOf(checkValue("text", "x".repeat(VALUE_LIMITS.text + 1))),
      "core.value.tooLong",
    )
    assert.strictEqual(codeOf(checkValue("url", "https://git.example.com/a")), null)
    assert.strictEqual(codeOf(checkValue("url", "ftp://git.example.com/a")), "core.value.notUrl")
    assert.strictEqual(codeOf(checkValue("url", "not a url")), "core.value.notUrl")
  })

  it("follows git's rules for branches", () => {
    for (const good of ["main", "feat/xyz-1", "fix_2", "release/1.2"]) {
      assert.strictEqual(checkValue("branch", good), null, good)
    }
    for (const bad of [
      "",
      "-x",
      "a..b",
      "a b",
      "a~1",
      "x.lock",
      "x/",
      "/x",
      "a:b",
      ".hidden",
      "a//b",
      "a@{1}",
      "x.",
    ]) {
      assert.strictEqual(codeOf(checkValue("branch", bad)), "core.value.notBranch", bad)
    }
  })

  it("checks numbers, booleans and dates", () => {
    assert.strictEqual(checkValue("number", 4.2), null)
    assert.strictEqual(codeOf(checkValue("number", "4")), "core.value.notNumber")
    assert.strictEqual(checkValue("boolean", false), null)
    assert.strictEqual(codeOf(checkValue("boolean", "true")), "core.value.notBoolean")
    assert.strictEqual(checkValue("date", "2026-12-11"), null)
    assert.strictEqual(checkValue("date", "2026-12-11T10:42:00Z"), null)
    assert.strictEqual(codeOf(checkValue("date", "11/12/2026")), "core.value.notDate")
    assert.strictEqual(codeOf(checkValue("date", "2026-13-45")), "core.value.notDate")
  })

  it("checks choices and targets", () => {
    const choice = { choice: ["small", "large"] }
    assert.strictEqual(checkValue(choice, "small"), null)
    assert.strictEqual(codeOf(checkValue(choice, "medium")), "core.value.notChoice")
    assert.strictEqual(checkValue({ target: "forge.merge_request" }, ref), null)
    assert.strictEqual(checkValue({ target: "*" }, ref), null)
    assert.strictEqual(codeOf(checkValue({ target: "tickets.issue" }, ref)), "core.value.notTarget")
    assert.strictEqual(
      codeOf(checkValue({ target: "*" }, "team/api!42")),
      "core.value.notAnyTarget",
    )
  })

  it("checks lists item by item, with the index in at", () => {
    assert.strictEqual(checkValue({ list: "number" }, [1, 2]), null)
    assert.strictEqual(codeOf(checkValue({ list: "number" }, 1)), "core.value.notList")
    assert.strictEqual(codeOf(checkValue({ list: "number" }, [1, "2"])), "core.value.notNumber@1")
    assert.strictEqual(
      codeOf(
        checkValue(
          { list: "string" },
          Array.from({ length: VALUE_LIMITS.list + 1 }, () => "a"),
        ),
      ),
      "core.value.tooMany",
    )
  })
})

describe("checkValue on records", () => {
  const finding = {
    record: { id: "string", line: "number", tags: { list: "string" } },
    required: ["id"],
  } as const

  it("checks each named field, the required ones not empty, others let through", () => {
    assert.strictEqual(codeOf(checkValue(finding, { id: "a", line: 3, extra: true })), null)
    assert.strictEqual(codeOf(checkValue(finding, { id: "a", line: null })), null)
    assert.strictEqual(codeOf(checkValue(finding, { line: 3 })), "core.value.fieldMissing@id")
    assert.strictEqual(
      codeOf(checkValue(finding, { id: "a", line: "3" })),
      "core.value.notNumber@line",
    )
    assert.strictEqual(
      codeOf(checkValue(finding, { id: "a", tags: ["x", 2] })),
      "core.value.notText@tags.1",
    )
    assert.strictEqual(codeOf(checkValue(finding, ["a"])), "core.value.notRecord")
    assert.strictEqual(codeOf(checkValue(finding, "a")), "core.value.notRecord")
  })

  it("checks a list of records item by item, with the index and the field in at", () => {
    const list = { list: finding }
    assert.strictEqual(codeOf(checkValue(list, [{ id: "a" }, { id: "b", line: 1 }])), null)
    assert.strictEqual(
      codeOf(checkValue(list, [{ id: "a" }, { line: 1 }])),
      "core.value.fieldMissing@1.id",
    )
    assert.strictEqual(codeOf(checkValue(list, [{ id: "a" }, null])), "core.value.notRecord@1")
    assert.strictEqual(codeOf(checkValue(list, { id: "a" })), "core.value.notList")
  })

  it("parses a record output from a JSON object", () => {
    assert.deepStrictEqual(coerceOutput(finding, '{"id":"a","line":2}'), {
      _tag: "Value",
      value: { id: "a", line: 2 },
    })
    const wrong = coerceOutput(finding, "[1]")
    assert.strictEqual(wrong._tag === "Invalid" ? wrong.issue.code : null, "core.value.notRecord")
  })
})

describe("checkValue on files", () => {
  const file = { name: "feedback.json", mediaType: "application/json", base64: "eyJhIjoxfQ==" }

  it("takes a named file of a media type, its bytes in base64", () => {
    assert.strictEqual(codeOf(checkValue("file", file)), null)
    assert.strictEqual(base64Bytes(file.base64), 7)
    assert.strictEqual(textOf(file), "feedback.json")
  })

  it("refuses what is not one, a name with a folder, a wrong type or base64, too many bytes", () => {
    assert.strictEqual(codeOf(checkValue("file", "eyJhIjoxfQ==")), "core.value.notFile")
    assert.strictEqual(
      codeOf(checkValue("file", { ...file, name: "../etc/passwd" })),
      "core.value.fileName",
    )
    assert.strictEqual(
      codeOf(checkValue("file", { ...file, mediaType: "json" })),
      "core.value.fileMediaType",
    )
    assert.strictEqual(
      codeOf(checkValue("file", { ...file, base64: "e$J=" })),
      "core.value.notFile",
    )
    const large = "A".repeat(((FILE_LIMITS.bytes + 3) / 3) * 4 + 4)
    assert.strictEqual(
      codeOf(
        checkValue("file", { ...file, base64: large.slice(0, large.length - (large.length % 4)) }),
      ),
      "core.value.fileTooLarge",
    )
  })

  it("is filled by a file only", () => {
    assert.isTrue(assignable("file", "file"))
    assert.isFalse(assignable("string", "file"))
    assert.isFalse(assignable("file", "text"))
  })
})

describe("textOf", () => {
  it("tells an object from a target by its type, when it is known", () => {
    const made = { kind: "bug", id: "7", label: "Crash" }
    const record: FieldType = { record: { kind: "string", id: "string", label: "string" } }
    assert.strictEqual(textOf(made, { target: "*" }), "Crash")
    assert.strictEqual(textOf(made, record), JSON.stringify(made))
    assert.strictEqual(textOf([made], { list: record }), `- ${JSON.stringify(made)}`)
    assert.strictEqual(textOf([made], { list: { target: "*" } }), "- Crash")
    // Not known: only what is a target and nothing more reads as one.
    assert.strictEqual(textOf(made), "Crash")
    const more = { ...made, line: 3 }
    assert.strictEqual(textOf(more), JSON.stringify(more))
  })

  it("reads a value the way a prompt shows it", () => {
    assert.strictEqual(textOf(null), "")
    assert.strictEqual(textOf("hi"), "hi")
    assert.strictEqual(textOf(3), "3")
    assert.strictEqual(textOf(true), "true")
    assert.strictEqual(textOf(["a", "b"]), "- a\n- b")
    assert.strictEqual(textOf(ref), "team/api!42")
    assert.strictEqual(textOf([ref]), "- team/api!42")
    assert.strictEqual(textOf({ b: 1 }), '{"b":1}')
  })
})

describe("envValueOf", () => {
  it("gives strings as is, scalars as text, null unset, others as JSON", () => {
    assert.strictEqual(envValueOf(null), null)
    assert.strictEqual(envValueOf("a b"), "a b")
    assert.strictEqual(envValueOf(42), "42")
    assert.strictEqual(envValueOf(false), "false")
    assert.strictEqual(envValueOf(["a"]), '["a"]')
    assert.strictEqual(envValueOf(ref), JSON.stringify(ref))
  })
})

describe("coerceOutput", () => {
  it("parses numbers and booleans", () => {
    assert.deepStrictEqual(coerceOutput("number", " 12.5 "), { _tag: "Value", value: 12.5 })
    assert.strictEqual(coerceOutput("number", "twelve")._tag, "Invalid")
    assert.strictEqual(coerceOutput("number", "")._tag, "Invalid")
    assert.deepStrictEqual(coerceOutput("boolean", "TRUE"), { _tag: "Value", value: true })
    assert.deepStrictEqual(coerceOutput("boolean", "0"), { _tag: "Value", value: false })
    assert.strictEqual(coerceOutput("boolean", "yes")._tag, "Invalid")
  })

  it("parses lists from a JSON array, each item checked", () => {
    assert.deepStrictEqual(coerceOutput({ list: "string" }, '["a","b"]'), {
      _tag: "Value",
      value: ["a", "b"],
    })
    assert.strictEqual(coerceOutput({ list: "number" }, '["a"]')._tag, "Invalid")
    assert.strictEqual(coerceOutput({ list: "number" }, "1,2")._tag, "Invalid")
  })

  it("keeps text as is, checked", () => {
    assert.deepStrictEqual(coerceOutput("string", "a=b"), { _tag: "Value", value: "a=b" })
    assert.strictEqual(coerceOutput("url", "nope")._tag, "Invalid")
    assert.deepStrictEqual(coerceOutput({ choice: ["x"] }, "x"), { _tag: "Value", value: "x" })
  })

  it("leaves targets to the kind's parse", () => {
    assert.deepStrictEqual(coerceOutput({ target: "forge.merge_request" }, " team/api!42 "), {
      _tag: "Unparsed",
      text: "team/api!42",
    })
  })
})

describe("valueIssues", () => {
  const people: FieldType = {
    list: {
      record: {
        name: "string",
        age: "integer",
        seen: { list: "datetime" },
        address: { record: { city: "string" }, required: ["city"] },
      },
      required: ["name"],
    },
  }
  const told = (type: FieldType, value: Value) =>
    valueIssues(type, value).map((one) => [one.code.replace("core.value.", ""), one.at])

  it("tells every problem at its place, however deep", () => {
    assert.deepStrictEqual(
      told(people, [
        { name: "Ada", age: 36, seen: ["2026-12-11T10:42:00Z"], address: { city: "Paris" } },
        { age: 1.5, seen: ["2026-12-11", null], address: {} },
        null,
      ]),
      [
        ["fieldMissing", "1.name"],
        ["notInteger", "1.age"],
        ["notDatetime", "1.seen.0"],
        ["notDatetime", "1.seen.1"],
        ["fieldMissing", "1.address.city"],
        ["notRecord", "2"],
      ],
    )
    assert.deepStrictEqual(told({ list: { list: "string" } }, [["a"], "b", null]), [
      ["notList", "1"],
      ["notList", "2"],
    ])
  })

  it("does not take what every object has for a field", () => {
    const inherited = Schema.decodeUnknownSync(FieldType)({
      record: { toString: "string" },
      required: ["toString"],
    })
    assert.deepStrictEqual(told(inherited, {}), [["fieldMissing", "toString"]])
  })

  it("stops telling past what helps", () => {
    assert.strictEqual(
      told(
        { list: "number" },
        Array.from({ length: 200 }, () => "x"),
      ).length,
      50,
    )
  })
})
