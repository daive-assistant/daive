import { fileURLToPath } from "node:url"
import { coreClient, TestApp } from "@daive/sandbox/testing"
import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, expect, it, layer } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import { LoopsMessages } from "../src/messages.ts"

/** A project that lists the plugin alone. */
const FIXTURE = fileURLToPath(new URL("./fixtures/loops", import.meta.url))

describe("loops", () => {
  layer(TestApp({ project: FIXTURE }), { excludeTestServices: true })("the plugin", (it) => {
    it.effect("loads, with its server and its web side", () =>
      Effect.gen(function* () {
        const core = yield* coreClient
        const plugins = yield* core
          .WatchPlugins()
          .pipe(Stream.runHead, Effect.map(Option.getOrThrow))
        assert.deepStrictEqual(
          plugins.map(({ manifest, state, server, web }) => ({
            id: manifest.id,
            state,
            server,
            web,
          })),
          [{ id: "loops", state: "active", server: true, web: true }],
        )
      }),
    )
  })

  it("follows the copy rules in its catalog", () => {
    expect(copyIssues(LoopsMessages)).toEqual([])
  })
})
