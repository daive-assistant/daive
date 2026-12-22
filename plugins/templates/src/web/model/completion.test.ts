import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { scopeOf } from "../../shared/markdown.ts"
import { completionOf } from "./completion.ts"

const SCOPE = scopeOf(
  {
    inputs: [
      { name: "app", type: "string", label: literal("App") },
      {
        name: "features",
        type: { list: { record: { name: "string", on: "boolean" } } },
        label: literal("Features"),
      },
    ],
  },
  null,
)
const WORDS = {
  inputs: "Inputs",
  data: "Data",
  item: (name: string) => name,
  blocks: "Blocks",
  if: "",
  else: "",
  each: "",
  close: "",
  type: () => "",
}

/** What is offered at the `^` of `marked`, and the text once `pick` is picked. */
const at = (marked: string, pick?: string) => {
  const caret = marked.indexOf("^")
  const text = marked.replace("^", "")
  const found = completionOf(text, caret, SCOPE, WORDS)
  if (found === null) return null
  if (pick === undefined) return found.groups.flatMap((one) => one.items.map((item) => item.path))
  const { from, to, text: put } = found.insert(pick)
  return text.slice(0, from) + put + text.slice(to)
}

describe("completionOf", () => {
  it("offers what can go there", () => {
    assert.isNull(at("a ^"))
    assert.isNull(at("{{ inputs.app }} ^"))
    assert.deepStrictEqual(at("{{ ^"), ["inputs.app", "inputs.features", "#if", "#each"])
    assert.deepStrictEqual(at("{{#each ^"), ["inputs.features"])
    assert.deepStrictEqual(at("{{#if inputs.app}}{{ ^"), [
      "inputs.app",
      "inputs.features",
      "/if",
      "else",
      "#if",
      "#each",
    ])
    assert.deepStrictEqual(at("{{#each inputs.features as f}}{{ ^")?.slice(2, 5), [
      "f.name",
      "f.on",
      "/each",
    ])
    assert.isNull(at("{{#each inputs.features as ^"))
  })

  it("writes the whole tag, over the one there", () => {
    assert.strictEqual(at("a {{ inp^ }} b", "inputs.app"), "a {{ inputs.app }} b")
    assert.strictEqual(at("{{^", "#each"), "{{#each ")
    assert.strictEqual(at("{{#if ^}}", "inputs.app"), "{{#if inputs.app}}")
    assert.strictEqual(at("{{#each ^", "inputs.features"), "{{#each inputs.features as feature}}")
    assert.strictEqual(
      at("{{#each inputs.features as feature}}{{#each ^", "inputs.features"),
      "{{#each inputs.features as feature}}{{#each inputs.features as feature2}}",
    )
  })
})
