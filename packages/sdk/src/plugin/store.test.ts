import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { literal } from "../contracts/index.ts"
import { defineStore, ref, STORE_FIELD_PATTERN, STORE_NAME_PATTERN, StoreSpec } from "./store.ts"

const store = defineStore({
  version: 2,
  kinds: {
    project: { id: "number", fields: { path: "string" }, indexes: ["path"] },
    merge_request: {
      id: "string",
      fields: { project: ref("project"), draft: "boolean", labels: "string[]" },
      indexes: ["project"],
      lazy: ["commits"],
    },
    pipeline: {
      id: "number",
      fields: { mergeRequest: ref("merge_request", { owner: true }), status: "string" },
    },
  },
  sources: {
    mine: { label: literal("Mine"), kinds: ["merge_request", "project"] },
  },
  channels: { socket: { label: literal("Connection"), sources: ["mine"] } },
})

describe("a store's declaration", () => {
  it("is data: it reads back as it was written", () => {
    assert.deepStrictEqual(
      Schema.decodeUnknownSync(StoreSpec)(JSON.parse(JSON.stringify(store))),
      store,
    )
  })

  it("says a reference by the kind it names, and whether that kind owns the row", () => {
    assert.deepStrictEqual(ref("project"), { ref: "project" })
    assert.deepStrictEqual(store.kinds.pipeline.fields.mergeRequest, {
      ref: "merge_request",
      owner: true,
    })
  })

  it("is not one when a field has a type the store does not read", () => {
    const decode = Schema.decodeUnknownOption(StoreSpec)
    assert.strictEqual(
      decode({ kinds: { project: { id: "number", fields: { at: "date" } } }, sources: {} })._tag,
      "None",
    )
    assert.strictEqual(decode({ kinds: {} })._tag, "None")
    assert.strictEqual(
      decode({ kinds: { project: { id: "uuid", fields: {} } }, sources: {} })._tag,
      "None",
    )
  })

  it("names kinds and sources in lower case, fields as properties are written", () => {
    assert.isTrue(STORE_NAME_PATTERN.test("merge_request"))
    assert.isFalse(STORE_NAME_PATTERN.test("mergeRequest"))
    assert.isFalse(STORE_NAME_PATTERN.test("forge.merge_request"))
    assert.isTrue(STORE_FIELD_PATTERN.test("mergeRequest"))
    assert.isFalse(STORE_FIELD_PATTERN.test("merge-request"))
    assert.isFalse(STORE_FIELD_PATTERN.test("$.path"))
  })
})
