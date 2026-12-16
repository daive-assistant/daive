import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, sep } from "node:path"
import { NodeHttpServer, NodeServices } from "@effect/platform-node"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { afterAll } from "vitest"
import { webFrom } from "../../../src/server/app/WebDist.ts"

/** A built interface: its page, and one asset. */
const dist = mkdtempSync(join(tmpdir(), "daive-web-"))
mkdirSync(join(dist, "assets"))
writeFileSync(join(dist, "index.html"), "page")
writeFileSync(join(dist, "assets", "app.js"), "code")
writeFileSync(join(tmpdir(), "daive-web-outside.txt"), "outside")
afterAll(() => {
  rmSync(dist, { recursive: true, force: true })
  rmSync(join(tmpdir(), "daive-web-outside.txt"), { force: true })
})

/** The folder named with a trailing separator, as a person may give it. */
const Served = HttpRouter.serve(webFrom(`${dist}${sep}`), {
  disableLogger: true,
  disableListenLog: true,
}).pipe(Layer.provideMerge(Layer.mergeAll(NodeHttpServer.layerTest, NodeServices.layer)))

const answerOf = (path: string) =>
  Effect.gen(function* () {
    const address = yield* HttpServer.addressFormattedWith((url) => Effect.succeed(url))
    const response = yield* Effect.promise(() => fetch(`${address}${path}`))
    return { status: response.status, body: yield* Effect.promise(() => response.text()) }
  })

layer(Served, { excludeTestServices: true })("the built interface", (it) => {
  describe("a path", () => {
    it.effect("that names a file gets it, even from a folder given with a trailing slash", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* answerOf("/assets/app.js"), { status: 200, body: "code" })
      }),
    )

    it.effect("that names no file gets the page", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* answerOf("/runs/42"), { status: 200, body: "page" })
      }),
    )

    it.effect("that does not decode is no error of the server", () =>
      Effect.gen(function* () {
        const { status } = yield* answerOf("/%E0%A4%A")
        assert.isTrue(status === 200 || status === 404, String(status))
      }),
    )

    it.effect("never reaches above the folder", () =>
      Effect.gen(function* () {
        const outside = yield* answerOf("/..%2fdaive-web-outside.txt")
        assert.strictEqual(outside.body, "page")
      }),
    )
  })
})
