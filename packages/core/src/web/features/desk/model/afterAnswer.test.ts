import { describe, expect, it } from "vitest"
import { afterAnswer, type DeskKind } from "./afterAnswer.ts"

const kinds: Readonly<Record<string, DeskKind>> = {
  p: "permission",
  q: "question",
  w: "confirm",
  plan: "plan",
  s: "secret",
  go: "approval",
  r: "other",
}
const kindOf = (id: string): DeskKind => kinds[id] ?? "other"

describe("afterAnswer", () => {
  it("opens the next line when it is a permission or a question", () => {
    expect(afterAnswer(["a", "p"], "a", kindOf)).toEqual({ next: "p", open: true })
    expect(afterAnswer(["a", "q"], "a", kindOf)).toEqual({ next: "q", open: true })
  })

  it("never opens a write, a plan, a secret or a go-ahead by itself", () => {
    for (const next of ["w", "plan", "s", "go", "r"]) {
      expect(afterAnswer(["a", next], "a", kindOf)).toEqual({ next, open: false })
    }
  })

  it("goes to the line before when the answered one was the last, to none when it was alone", () => {
    expect(afterAnswer(["p", "a"], "a", kindOf)).toEqual({ next: "p", open: true })
    expect(afterAnswer(["a"], "a", kindOf)).toEqual({ next: null, open: false })
  })
})
