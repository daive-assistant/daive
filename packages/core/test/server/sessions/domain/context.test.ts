import type { ContextUsage } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  contextAfter,
  windowOf,
  withWindow,
} from "../../../../src/server/sessions/domain/context.ts"

const measured = {
  model: "claude-opus-5-5",
  inputTokens: 6,
  cacheCreationTokens: 1_200,
  cacheReadTokens: 40_000,
  outputTokens: 300,
}

const known: ContextUsage = { ...measured, windowTokens: 200_000 }

describe("contextAfter", () => {
  it("takes the counts of the last call, and the window it knew of the same model", () => {
    expect(contextAfter(null, measured)).toEqual({ ...measured, windowTokens: null })
    expect(contextAfter(known, { ...measured, cacheReadTokens: 50_000 })).toEqual({
      ...known,
      cacheReadTokens: 50_000,
    })
  })

  it("forgets the window of another model", () => {
    expect(
      contextAfter(known, { ...measured, model: "claude-sonnet-5-5" })?.windowTokens,
    ).toBeNull()
  })

  it("changes nothing when a block of the same answer tells the same counts", () => {
    expect(contextAfter(known, measured)).toBeNull()
  })
})

describe("windowOf", () => {
  const windows = [
    { model: "claude-opus-5-5[1m]", canonical: "claude-opus-5-5", tokens: 1_000_000 },
    { model: "claude-haiku-5-5", canonical: null, tokens: 200_000 },
  ]

  it("finds the window of a model by its name, its variant or its canonical id", () => {
    expect(windowOf("claude-haiku-5-5", windows)).toBe(200_000)
    expect(windowOf("claude-opus-5-5", windows)).toBe(1_000_000)
    expect(windowOf("claude-opus-5-5[1m]", windows)).toBe(1_000_000)
  })

  it("is null for a model the turn did not call", () => {
    expect(windowOf("claude-sonnet-5-5", windows)).toBeNull()
  })
})

describe("withWindow", () => {
  it("sets the window of the context's model, once", () => {
    const windows = [{ model: "claude-opus-5-5", canonical: null, tokens: 200_000 }]
    expect(withWindow({ ...known, windowTokens: null }, windows)).toEqual(known)
    expect(withWindow(known, windows)).toBeNull()
    expect(withWindow(null, windows)).toBeNull()
  })
})
