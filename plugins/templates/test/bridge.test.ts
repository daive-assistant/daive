import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  BRIDGE,
  boundedHeight,
  FRAME_HEIGHT,
  frameMessageOf,
  ShowMessage,
} from "../src/shared/bridge.ts"
import { bootOf, formErrorOf, messageOf, showOf } from "../src/web/library/show.ts"

describe("what a frame says", () => {
  it("is read when it is one of its messages, as its side writes them", () => {
    for (const told of [
      { type: "ready" },
      { type: "height", height: 12.5 },
      { type: "failed", message: "Broken" },
      { type: "failed", message: null },
      { type: "success", outputs: { environment: "review-7", options: ["fixtures"] } },
      { type: "error", error: { message: "No", code: "given-up", details: [1] } },
    ] as const) {
      assert.deepStrictEqual(frameMessageOf(messageOf(told)), { daive: BRIDGE, ...told })
    }
    const long = frameMessageOf(messageOf({ type: "failed", message: "x".repeat(5_000) }))
    assert.strictEqual(long?.type === "failed" ? long.message?.length : 0, 2_000)
  })

  it("reads a form's error however its view tells it", () => {
    assert.deepStrictEqual(formErrorOf("No branch"), { message: "No branch" })
    assert.deepStrictEqual(formErrorOf(new Error("No branch")), { message: "No branch" })
    assert.deepStrictEqual(formErrorOf({}), { message: "The form gave no reason." })
  })

  it("is dropped when it is anything else", () => {
    for (const value of [
      { daive: BRIDGE, type: "success", outputs: [] },
      { daive: BRIDGE, type: "error", error: { message: "" } },
      { daive: BRIDGE, type: "error", error: "No" },
      null,
      "ready",
      { type: "ready" },
      { daive: "other", type: "ready" },
      { daive: BRIDGE, type: "navigate", to: "https://example.com" },
      { daive: BRIDGE, type: "height", height: "12" },
      { daive: BRIDGE, type: "height", height: Number.NaN },
      { daive: BRIDGE, type: "height", height: Number.POSITIVE_INFINITY },
      { daive: BRIDGE, type: "height", height: -1 },
      { daive: BRIDGE, type: "failed", message: { toString: "x" } },
      { daive: BRIDGE, type: "failed", message: "x".repeat(2_001) },
    ]) {
      assert.isNull(frameMessageOf(value), JSON.stringify(value))
    }
  })

  it("never makes a frame taller than its bound", () => {
    assert.strictEqual(boundedHeight(1e6), FRAME_HEIGHT.max)
    assert.strictEqual(boundedHeight(0), FRAME_HEIGHT.min)
    assert.strictEqual(boundedHeight(300.2), 301)
  })
})

describe("what the page says", () => {
  const show = { daive: BRIDGE, type: "show", inputs: { a: 1 }, data: { b: [1] }, theme: "dark" }

  it("is read by the frame as the page writes it", () => {
    const sent = Schema.encodeUnknownSync(ShowMessage)(show)
    assert.deepStrictEqual(showOf(sent), { inputs: { a: 1 }, data: { b: [1] }, theme: "dark" })
  })

  it("is dropped by the frame when it is anything else", () => {
    for (const value of [
      null,
      [],
      { ...show, daive: "other" },
      { ...show, type: "run" },
      { ...show, inputs: null },
      { ...show, data: [] },
      { ...show, theme: "auto" },
    ]) {
      assert.isNull(showOf(value), JSON.stringify(value))
    }
  })
})

describe("what an exported file holds", () => {
  it("is shown in the reader's theme, or not at all", () => {
    assert.deepStrictEqual(bootOf(`{"inputs":{"a":1},"data":{}}`), {
      inputs: { a: 1 },
      data: {},
      theme: "auto",
    })
    assert.isNull(bootOf("{"))
    assert.isNull(bootOf(`{"inputs":[],"data":{}}`))
  })
})
