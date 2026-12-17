import { type DeclaredStore, literal, type OperationInfo } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { functionNameOf, pluginOfferOf, scriptModuleOfPlugin } from "./rpcs.ts"
import { isStarter, SCRIPT_STARTERS, starterOf } from "./starters.ts"

const info = (id: string, effect: "read" | "write", targetless?: boolean): OperationInfo => ({
  id,
  plugin: id.slice(0, id.indexOf(".")),
  kind: "gitlab.merge_request",
  ...(targetless === undefined ? {} : { targetless }),
  label: literal(id),
  description: `Does ${id}.`,
  inputs: [],
  outputs: [],
  effect,
  confirm: effect === "write",
  trust: "outside",
})

describe("functionNameOf", () => {
  it("names a function in camel case, without its plugin", () => {
    assert.strictEqual(functionNameOf("gitlab.read_merge_request"), "readMergeRequest")
    assert.strictEqual(functionNameOf("gitlab.post_review"), "postReview")
    assert.strictEqual(functionNameOf("forge.list"), "list")
    assert.strictEqual(functionNameOf("forge.retry_job_2"), "retryJob2")
    assert.strictEqual(functionNameOf("forge.a__b_"), "aB")
  })
})

describe("scriptModuleOfPlugin", () => {
  it("makes a plugin's module of its own functions, a write said as one", () => {
    const functions = [
      info("gitlab.read_merge_request", "read"),
      info("other.read_thing", "read"),
      info("gitlab.post_review", "write"),
      info("gitlab.create_issue", "write", true),
      // A twin by its name in the module: the module exports the first, and so does the list.
      info("gitlab.create__issue", "read"),
      info("gitlab.store", "read"),
    ]
    const store: DeclaredStore = {
      plugin: "gitlab",
      kinds: [{ kind: "gitlab.merge_request", id: "string", fields: { state: "string" } }],
      sources: [],
    }
    const offer = pluginOfferOf("gitlab", {
      functions,
      stores: [{ ...store, plugin: "other" }, store],
    })
    const module = scriptModuleOfPlugin("gitlab", "GitLab", offer)
    // The module's `store` is the plugin's rows: a function of that name gives way to it.
    assert.strictEqual(module.store, store)
    assert.isTrue(pluginOfferOf("gitlab", { functions, stores: [] }).functions.has("store"))
    assert.isNull(pluginOfferOf("gitlab", { functions, stores: [{ ...store, kinds: [] }] }).store)
    assert.strictEqual(module.specifier, "daive:gitlab")
    assert.strictEqual(module.name, "GitLab")
    assert.deepStrictEqual(
      module.functions.map((one) => [one.name, one.function, one.writes, one.targetless]),
      [
        ["readMergeRequest", "gitlab.read_merge_request", false, false],
        ["postReview", "gitlab.post_review", true, false],
        ["createIssue", "gitlab.create_issue", true, true],
      ],
    )
    assert.strictEqual(module.functions[0]?.description, "Does gitlab.read_merge_request.")
  })
})

describe("the starters", () => {
  it("start with the blank one, and a starter's code is still a starter", () => {
    assert.strictEqual(SCRIPT_STARTERS[0]?.id, "blank")
    assert.strictEqual(starterOf(), SCRIPT_STARTERS[0]?.code)
    assert.strictEqual(starterOf("nothing"), starterOf("blank"))
    for (const starter of SCRIPT_STARTERS) {
      assert.isTrue(isStarter(starter.code), starter.id)
      assert.include(starter.code, 'from "daive:core"')
      assert.include(starter.code, "export default async function (input: Input)")
    }
    assert.isTrue(isStarter("  \n"))
    assert.isFalse(isStarter(`${starterOf()}// mine\n`))
  })
})
