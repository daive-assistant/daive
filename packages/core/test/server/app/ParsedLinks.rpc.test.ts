import { join } from "node:path"
import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { eventually, FIXTURE_PLUGINS } from "../../helpers.ts"

/** A note that links to a thing by its address, and the plugin that recognizes it, loaded after. */
const App = TestApp({
  plugins: ["link-declarer", "link-parser"].map((id) => join(FIXTURE_PLUGINS, id)),
})

// Real sockets and timers: run on the live clock instead of TestClock.
layer(App, { excludeTestServices: true })("a link named by an address", (it) => {
  describe("that nobody recognized when it was published", () => {
    it.effect("appears once the plugin that recognizes the address loads", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const linked = yield* eventually(
          client.ListLinks({ target: { kind: "link-declarer.note", id: "n1" } }),
          (all) => all.length > 0,
        )
        assert.deepStrictEqual(
          linked.map(({ link, other }) => [link.relation, link.certainty, other.ref, other.label]),
          [["link-declarer.about", "certain", { kind: "link-parser.thing", id: "7" }, "thing 7"]],
        )
      }),
    )
  })
})
