import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import type { GitHub } from "../src/server/application/github.ts"
import { issueKind, type KindInput, pullRequestKind } from "../src/server/application/kind.ts"
import type { Sources } from "../src/server/application/sources.ts"
import type { Filters, Views } from "../src/server/application/views.ts"

describe("the end of a guessed link", () => {
  /** The kinds on a copy that holds `acme/api#7`; what GitHub itself is asked is in `asked`. */
  const kinds = () => {
    const asked: Array<string> = []
    const held = { kind: "pull_request" as const, id: "PR_7" }
    const input: KindInput = {
      github: {
        heldIdOf: ({ number }: { readonly number: number }) =>
          Effect.succeed(number === 7 ? held : null),
        idOf: ({ number }: { readonly number: number }) =>
          Effect.sync(() => {
            asked.push(`#${number}`)
            return number === 7 ? held : { kind: "issue" as const, id: "I_8" }
          }),
      } as unknown as GitHub["Service"],
      sources: {} as unknown as Sources,
      views: { changes: Stream.empty } as unknown as Views,
      filters: { changes: Stream.empty } as unknown as Filters,
      origin: Effect.succeed("https://github.com"),
      repositories: Stream.empty,
    }
    return { asked, pullRequests: pullRequestKind(input), issues: issueKind(input) }
  }

  it.effect("is one the copy holds, and has GitHub asked nothing", () =>
    Effect.gen(function* () {
      const { asked, pullRequests, issues } = kinds()
      const guessed = { guessed: true }
      assert.deepStrictEqual(yield* pullRequests.parse?.("acme/api#7", guessed) ?? Effect.void, {
        kind: "github.pull_request",
        id: "PR_7",
      })
      assert.isNull(yield* issues.parse?.("acme/api#8", guessed) ?? Effect.void)
      assert.deepStrictEqual(asked, [])
      // Mine, or a certain one: read when the copy does not hold it.
      assert.deepStrictEqual(yield* issues.parse?.("acme/api#8") ?? Effect.void, {
        kind: "github.issue",
        id: "I_8",
      })
      assert.deepStrictEqual(asked, ["#8"])
    }),
  )
})
