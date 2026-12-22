import { describe, expect, it } from "vitest"
import {
  AUTHOR_PROMPT_DEFAULT,
  AUTHOR_PROMPT_PATTERN,
  commandOfPrompt,
  renderAuthorPrompt,
} from "./author.ts"

describe("the first message of Create with Claude", () => {
  it("is the one I set, with both fields as typed", () => {
    expect(
      renderAuthorPrompt(AUTHOR_PROMPT_DEFAULT, " standup-notes ", "Writes my notes.\nShort ones."),
    ).toBe(
      'I want to create the skill "standup-notes". What it should do: Writes my notes.\nShort ones.',
    )
  })

  it("names the command it calls, if it starts with one", () => {
    expect(commandOfPrompt("/write-a-skill {{ name }}: {{ description }}")).toBe("write-a-skill")
    expect(commandOfPrompt(AUTHOR_PROMPT_DEFAULT)).toBeNull()
  })

  it("is a setting that must say both fields", () => {
    const pattern = new RegExp(AUTHOR_PROMPT_PATTERN, "u")
    expect(pattern.test(AUTHOR_PROMPT_DEFAULT)).toBe(true)
    expect(pattern.test("Write {{name}}:\n{{ description }}")).toBe(true)
    expect(pattern.test("Write a skill: {{ description }}")).toBe(false)
    expect(pattern.test("Write the skill {{ name }}")).toBe(false)
  })
})
