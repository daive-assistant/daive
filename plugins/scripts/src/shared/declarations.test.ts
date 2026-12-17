import { literal, t } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { EDITOR_FILE_HEADER, inputDeclarationsOf, inputsTypeOf, tsTypeOf } from "./declarations.ts"

describe("the declarations of a script's inputs", () => {
  it("types each input as the script receives it, optional only without a value", () => {
    const text = inputDeclarationsOf([
      { name: "branch", type: "branch", label: literal("Source branch") },
      {
        name: "reviewers",
        type: { list: "string" },
        label: literal("Reviewers"),
        required: false,
      },
      {
        name: "size",
        type: { choice: ["small", "large"] },
        label: literal("Size */ here"),
        required: false,
        default: "small",
      },
      { name: "mr", type: { target: "gitlab.merge_request" }, label: literal("MR") },
    ])
    assert.include(text, "type Input = {")
    assert.include(text, "  /** Source branch */\n  readonly branch: string")
    assert.include(text, "readonly reviewers?: ReadonlyArray<string>")
    // A default always gives a value; a doc comment never closes early.
    assert.include(text, 'readonly size: "small" | "large"')
    assert.include(text, "Size *\\/ here")
    assert.include(
      text,
      "readonly mr: { readonly kind: string; readonly id: string; readonly label: string }",
    )
    assert.notInclude(text, "export")
  })

  it("types records and lists of records, their unrequired fields nullable", () => {
    assert.strictEqual(
      tsTypeOf({ list: { record: { file: "path", line: "number" }, required: ["file"] } }),
      "ReadonlyArray<{ readonly file: string; readonly line?: number | null }>",
    )
    assert.strictEqual(tsTypeOf("boolean"), "boolean")
    assert.strictEqual(tsTypeOf({ record: {} }), "Readonly<Record<string, unknown>>")
  })

  it("writes an empty type for no input, under the header Daive puts on its files", () => {
    const text = inputDeclarationsOf([])
    assert.isTrue(text.startsWith(EDITOR_FILE_HEADER))
    assert.include(text, "type Input = {\n}")
  })

  it("quotes a name that is not an identifier, and joins an input's help to its label", () => {
    assert.include(
      inputsTypeOf([
        {
          name: "base-branch",
          type: "branch",
          label: literal("Base"),
          help: literal("Where to start"),
        },
      ]),
      '/** Base: Where to start */\n  readonly "base-branch": string',
    )
  })

  it("lets a caller leave out an input with a default, which the program receives filled", () => {
    const inputs = [
      { name: "depth", type: "number" as const, label: literal("Depth"), default: 2 },
      { name: "note", type: "text" as const, label: t("hello.input.note"), required: false },
    ]
    assert.strictEqual(
      inputsTypeOf(inputs),
      "{\n  /** Depth */\n  readonly depth: number\n  readonly note?: string\n}",
    )
    assert.strictEqual(
      inputsTypeOf(inputs, { received: false }),
      "{\n  /** Depth */\n  readonly depth?: number\n  readonly note?: string\n}",
    )
  })

  it("indents nested fields as asked", () => {
    assert.strictEqual(
      inputsTypeOf([{ name: "dry", type: "boolean", label: literal("Dry run") }], {
        indent: "    ",
      }),
      "{\n    /** Dry run */\n    readonly dry: boolean\n  }",
    )
  })
})
