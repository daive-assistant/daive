import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ChildEnv } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { accessLinkOf, makeRunToken, writeAccessFile } from "../../../src/cli/access.ts"
import {
  AccessToken,
  BASE_ALLOW,
  ChildEnvFromProcess,
  CLAUDE_CODE_ALLOW,
  claudeCodeEnvOf,
  linkOf,
  makeAccessToken,
  needsAccess,
  pick,
  Redactor,
  sameToken,
  takeAccessToken,
  tokenOf,
} from "../../../src/server/platform/index.ts"

const TOKEN = "kH3v0B9rT8pQ2wXy5zA1cD4eF6gH7iJ8kL9mN0oP1qR"

describe("the access token", () => {
  it("is 32 random bytes, new each time, fit for a URL fragment and a subprotocol", () => {
    const one = Redacted.value(makeAccessToken())
    const two = Redacted.value(makeAccessToken())
    assert.notStrictEqual(one, two)
    assert.match(one, /^[A-Za-z0-9_-]{43}$/)
    assert.match(makeRunToken(), /^[A-Za-z0-9_-]{43}$/)
  })

  it("is compared whole: another, a prefix or a longer one is not it", () => {
    assert.isTrue(sameToken(TOKEN, TOKEN))
    assert.isFalse(sameToken(TOKEN, TOKEN.slice(0, -1)))
    assert.isFalse(sameToken(TOKEN, `${TOKEN}x`))
    assert.isFalse(sameToken(TOKEN, ""))
    assert.isFalse(sameToken(TOKEN, TOKEN.toLowerCase()))
  })

  it("is read from a page's subprotocol, or a program's bearer header", () => {
    assert.strictEqual(
      tokenOf({ authorization: undefined, protocols: `daive, daive.access.${TOKEN}` }),
      TOKEN,
    )
    assert.strictEqual(tokenOf({ authorization: `Bearer ${TOKEN}`, protocols: undefined }), TOKEN)
    assert.strictEqual(tokenOf({ authorization: `bearer  ${TOKEN} `, protocols: "daive" }), TOKEN)
    assert.isNull(tokenOf({ authorization: undefined, protocols: "daive" }))
    assert.isNull(tokenOf({ authorization: `Basic ${TOKEN}`, protocols: undefined }))
    assert.isNull(tokenOf({ authorization: "Bearer", protocols: undefined }))
    assert.isNull(tokenOf({ authorization: undefined, protocols: undefined }))
  })

  it("is asked of every RPC, every WebSocket and every write, never of the page's files", () => {
    for (const path of ["/rpc", "/rpc/access", "/rpc/plugins/greeter", "/rpc/sandbox"]) {
      assert.isTrue(needsAccess({ method: "GET", path, upgrade: undefined }), path)
    }
    assert.isTrue(needsAccess({ method: "GET", path: "/elsewhere", upgrade: "websocket" }))
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      assert.isTrue(needsAccess({ method, path: "/anything", upgrade: undefined }), method)
    }
    for (const path of ["/", "/index.html", "/assets/index-1a2b.js", "/rpcs.js"]) {
      assert.isFalse(needsAccess({ method: "GET", path, upgrade: undefined }), path)
      assert.isFalse(needsAccess({ method: "HEAD", path, upgrade: undefined }), path)
    }
  })

  it("opens the interface from a link that holds it in its fragment, the same for the command", () => {
    const token = Redacted.make(TOKEN)
    assert.strictEqual(
      linkOf("http://localhost:5900/", token),
      `http://localhost:5900/#access=${TOKEN}`,
    )
    assert.strictEqual(
      accessLinkOf("http://localhost:5900", TOKEN),
      linkOf("http://localhost:5900", token),
    )
  })

  it.effect("checks in constant time and is scrubbed from what the app keeps", () =>
    Effect.gen(function* () {
      const access = yield* AccessToken
      assert.isTrue(yield* access.check(TOKEN))
      assert.isFalse(yield* access.check(`${TOKEN}x`))
      assert.isFalse(yield* access.check(null))
      const redactor = yield* Redactor
      assert.notInclude(yield* redactor.scrub(`said ${TOKEN} here`), TOKEN)
      assert.notInclude(String(access.value), TOKEN)
    }).pipe(
      Effect.provide(
        AccessToken.layer(Redacted.make(TOKEN)).pipe(Layer.provideMerge(Redactor.layer)),
      ),
    ),
  )
})

describe("the token and the environment", () => {
  it("is taken out of the server's environment as it is read", () => {
    process.env.DAIVE_ACCESS_TOKEN = TOKEN
    const taken = takeAccessToken()
    assert.strictEqual(taken === null ? null : Redacted.value(taken), TOKEN)
    assert.isUndefined(process.env.DAIVE_ACCESS_TOKEN)
    assert.isNull(takeAccessToken())
  })

  it.effect("never reaches a child: once taken, and by no allow-list anyway", () =>
    Effect.gen(function* () {
      process.env.DAIVE_ACCESS_TOKEN = TOKEN
      takeAccessToken()
      const env = yield* ChildEnv.pipe(Effect.provide(ChildEnvFromProcess))
      const all = [env.base, env.forClaudeCode, env.forGit, env.forScript({ A: "1" })]
      for (const one of all) {
        assert.isUndefined(one.DAIVE_ACCESS_TOKEN)
        assert.notInclude(JSON.stringify(one), TOKEN)
      }
      // Even left in the environment, no allow-list names it.
      const leftOver = { PATH: "/usr/bin", DAIVE_ACCESS_TOKEN: TOKEN }
      assert.notInclude(JSON.stringify(pick(leftOver, BASE_ALLOW)), TOKEN)
      assert.notInclude(JSON.stringify(pick(leftOver, CLAUDE_CODE_ALLOW)), TOKEN)
      assert.notInclude(JSON.stringify(claudeCodeEnvOf(leftOver)), TOKEN)
    }).pipe(Effect.ensuring(Effect.sync(() => delete process.env.DAIVE_ACCESS_TOKEN))),
  )
})

describe("a sandbox's access file", () => {
  it("is readable by its user alone, in a folder of the run's own", () => {
    const folder = mkdtempSync(join(tmpdir(), "daive-access-"))
    try {
      const file = writeAccessFile(folder, TOKEN)
      assert.strictEqual(readFileSync(file, "utf8").trim(), TOKEN)
      assert.strictEqual(statSync(file).mode & 0o777, 0o600)
      assert.strictEqual(statSync(folder).mode & 0o077, 0)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})
