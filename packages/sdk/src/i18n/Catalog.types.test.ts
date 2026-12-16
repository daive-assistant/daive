/**
 * What the typecheck refuses. Each `@ts-expect-error` must meet an error, or `pnpm typecheck` fails:
 * the lines below prove that `text()` checks its parameters against the English messages. The vitest cases only make the file run.
 */
import { assert, describe, it } from "@effect/vitest"
import { defineMessages } from "./Catalog.ts"
import { literal, type Text } from "./Text.ts"
import { Sessions } from "./testCatalogs.ts"

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

/** The schema's types are the declared `Text`, decoded and encoded. */
export const schemaMatchesType: Same<typeof Text.Type, Text> & Same<typeof Text.Encoded, Text> =
  true

export const wrongTextParams = (): ReadonlyArray<Text> => [
  // @ts-expect-error: `n` is a number
  Sessions.text("count", { n: "2" }),
  // @ts-expect-error: a number parameter takes no Text
  Sessions.text("count", { n: literal("2") }),
  // @ts-expect-error: `id` is missing
  Sessions.text("unknown", {}),
  // @ts-expect-error: the parameters are missing
  Sessions.text("unknown"),
  // @ts-expect-error: a fixed sentence takes no parameter
  Sessions.text("title", { id: "x" }),
  // @ts-expect-error: no such key
  Sessions.text("nope"),
]

export const booleanParamCannotBeGiven = () => {
  const Flags = defineMessages("test", {
    en: { flag: (p: { on: boolean }) => (p.on ? "yes" : "no") },
  })
  // @ts-expect-error: a boolean cannot cross the wire
  return Flags.text("flag", { on: true })
}

describe("Catalog types", () => {
  it("accepts a Text where a message takes a string", () => {
    const text = Sessions.text("readFailed", { what: "x", reason: literal("timeout") })
    assert.deepStrictEqual(text, {
      key: "core.sessions.readFailed",
      params: { what: "x", reason: { literal: "timeout" } },
    })
  })
})
