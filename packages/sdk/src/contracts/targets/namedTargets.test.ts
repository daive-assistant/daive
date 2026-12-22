import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { FieldType } from "../values/FieldType.ts"
import { checkValue } from "../values/Value.ts"
import { readTargets } from "./namedTargets.ts"
import type { TargetSummary } from "./Target.ts"

const summary = (kind: string, label: string): TargetSummary => ({
  ref: { kind, id: `${kind}/${label}` },
  label,
  title: label,
  url: null,
  href: null,
  stages: [],
})

const parse = (text: string) =>
  Effect.succeed(
    text === "both"
      ? [summary("todo.item", text), summary("forge.issue", text)]
      : text.startsWith("#")
        ? [summary("forge.issue", text)]
        : [],
  )

const ISSUE = { target: "forge.issue" } as const
const ref = (label: string) => ({ kind: "forge.issue", id: `forge.issue/${label}`, label })

describe("readTargets", () => {
  it.effect("reads a target by its reference wherever its type holds one", () =>
    Effect.gen(function* () {
      const type: FieldType = {
        list: { record: { issue: ISSUE, note: "string", more: { list: ISSUE } } },
      }
      const read = yield* readTargets(
        type,
        [{ issue: "#1", note: "#2", more: ["#3", ref("#4")], extra: "#5" }, { issue: ref("#6") }],
        parse,
      )
      assert.deepStrictEqual(read, {
        value: [
          { issue: ref("#1"), note: "#2", more: [ref("#3"), ref("#4")], extra: "#5" },
          { issue: ref("#6") },
        ],
        unknown: [],
      })
      assert.isNull(checkValue(type, read.value))
      assert.deepStrictEqual((yield* readTargets(ISSUE, "#1", parse)).value, ref("#1"))
    }),
  )

  it.effect("tells the texts that name none, each at its place, and leaves them", () =>
    Effect.gen(function* () {
      const type: FieldType = { record: { found: { list: ISSUE } } }
      const read = yield* readTargets(type, { found: ["#1", "nowhere"] }, parse)
      assert.deepStrictEqual(read, {
        value: { found: [ref("#1"), "nowhere"] },
        unknown: [{ text: "nowhere", kind: "forge.issue", at: "found.1" }],
      })
    }),
  )

  it.effect("takes the target of the kind its type wants, else the first", () =>
    Effect.gen(function* () {
      const of = (type: FieldType) =>
        Effect.map(readTargets(type, "both", parse), ({ value }) => value)
      assert.deepStrictEqual(yield* of(ISSUE), ref("both"))
      assert.propertyVal(yield* of({ target: "*" }), "kind", "todo.item")
    }),
  )

  it.effect("leaves a value that is not what its type says", () =>
    Effect.gen(function* () {
      for (const value of [3, null, "text", [1]]) {
        const read = yield* readTargets({ record: { issue: ISSUE } }, value, parse)
        assert.deepStrictEqual(read, { value, unknown: [] })
      }
    }),
  )
})
