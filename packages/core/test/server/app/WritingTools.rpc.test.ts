import { join } from "node:path"
import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { ToolRegistry } from "../../../src/server/sessions/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { FIXTURE_PLUGINS, first } from "../../helpers.ts"

/** A plugin whose session tool writes outside without a confirmation of its own. */
const App = TestApp({ plugins: [join(FIXTURE_PLUGINS, "unconfirmed-write")] })

// Real sockets and timers: run on the live clock instead of TestClock.
layer(App, { excludeTestServices: true })("a session tool that writes", (it) => {
  describe("without a confirmation", () => {
    it.effect("keeps its plugin from loading, with why, and reaches no session", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const plugins = yield* first(client.WatchPlugins(), (all) =>
          all.some((one) => one.manifest.id === "unconfirmed-write" && one.state === "failed"),
        )
        const error = plugins.find((one) => one.manifest.id === "unconfirmed-write")?.error
        const said =
          error !== null && error !== undefined && "literal" in error ? error.literal : ""
        assert.include(said, 'The tool "post_anyway" of unconfirmed-write writes outside')
        assert.include(said, 'give it "confirm"')
        assert.notInclude(yield* (yield* ToolRegistry).names, "unconfirmed-write_post_anyway")
      }),
    )
  })
})
