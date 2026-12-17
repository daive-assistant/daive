import { assert, describe, it } from "@effect/vitest"
import { literal } from "../values/Text.ts"
import { sessionPolicyOf, type TargetKindInfo } from "./Target.ts"

const kind = (name: string, session?: TargetKindInfo["session"]): TargetKindInfo => ({
  kind: name,
  plugin: "demo",
  label: literal(name),
  plural: literal(name),
  fields: [],
  stages: [],
  hasBranch: false,
  parses: false,
  events: [],
  views: [],
  ...(session === undefined ? {} : { session }),
})

const on = (...kinds: ReadonlyArray<string>) => kinds

describe("the session policy of a launch's targets", () => {
  const kinds = [
    kind("a", {
      daiveTools: ["x", "y"],
      disallowedTools: ["Bash(git push:*)"],
      modes: ["default"],
    }),
    kind("b", { daiveTools: ["y", "z"], disallowedTools: ["Write"] }),
    kind("c"),
  ]

  it("is none when no kind of its targets has one", () => {
    assert.isNull(sessionPolicyOf(kinds, on("c")))
    assert.isNull(sessionPolicyOf(kinds, on()))
  })

  it("is the kind's own for one target", () => {
    assert.deepStrictEqual(sessionPolicyOf(kinds, on("a", "c")), {
      disallowedTools: ["Bash(git push:*)"],
      daiveTools: ["x", "y"],
      modes: ["default"],
    })
  })

  it("denies every rule and allows only what all allow", () => {
    assert.deepStrictEqual(sessionPolicyOf(kinds, on("a", "b")), {
      disallowedTools: ["Bash(git push:*)", "Write"],
      daiveTools: ["y"],
      modes: ["default"],
    })
  })
})
