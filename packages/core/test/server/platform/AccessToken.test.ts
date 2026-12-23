import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import {
  accessLinkOf,
  ACCESS_PIPE_FD as CLI_ACCESS_PIPE_FD,
  ACCESS_PIPE_FLAG as CLI_ACCESS_PIPE_FLAG,
  makeRunToken,
  writeAccessFile,
} from "../../../src/cli/access.ts"
import { startServer } from "../../../src/cli/launch.ts"
import {
  ACCESS_PIPE_FD,
  ACCESS_PIPE_FLAG,
  AccessToken,
  linkOf,
  makeAccessToken,
  needsAccess,
  Redactor,
  routedPathOf,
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

  it("reads the path as the router matches it: decoded, without its query, `//` as `/`", () => {
    assert.strictEqual(routedPathOf("/%72pc/access?x=1"), "/rpc/access")
    assert.strictEqual(routedPathOf("//rpc//access#top"), "/rpc/access")
    assert.strictEqual(routedPathOf("/assets/a%20b.js"), "/assets/a b.js")
    assert.isNull(routedPathOf("/%E0%A4%A"))
    assert.isTrue(needsAccess({ method: "GET", path: routedPathOf("/%72pc"), upgrade: undefined }))
    assert.isTrue(needsAccess({ method: "GET", path: null, upgrade: undefined }))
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

describe("the token's handover", () => {
  it("is never read without the launcher's flag", async () => {
    assert.isNull(await takeAccessToken(["node", "main.ts"]))
  })

  it("is the same pipe for the command and the server", () => {
    assert.strictEqual(ACCESS_PIPE_FLAG, CLI_ACCESS_PIPE_FLAG)
    assert.strictEqual(ACCESS_PIPE_FD, CLI_ACCESS_PIPE_FD)
  })

  for (const sandbox of [false, true]) {
    it(`reaches ${sandbox ? "a sandbox's" : "the"} server over its pipe, never its environment`, async () => {
      const seen = await probe({ sandbox, token: TOKEN })
      assert.strictEqual(seen.token, TOKEN)
      assert.notInclude(JSON.stringify(seen.env), TOKEN)
      // What any process of the same user reads of it: the environment it started with.
      if (seen.ps !== null) {
        assert.include(seen.ps, "PATH=")
        assert.notInclude(seen.ps, TOKEN)
      }
    })
  }

  it("reaches a watched server over its pipe beside its IPC channel", async () => {
    const seen = await probe({ sandbox: false, token: TOKEN, ipc: true })
    assert.strictEqual(seen.token, TOKEN)
    assert.notInclude(JSON.stringify(seen.env), TOKEN)
    // Node takes the channel's name out of the server's environment once it opened it: nothing
    // passes it on to a child.
    assert.notProperty(seen.env, "NODE_CHANNEL_FD")
  })

  it("gives no token when the pipe holds none: the server makes its own", async () => {
    const seen = await probe({ sandbox: true, token: "" })
    assert.isNull(seen.token)
  })
})

interface Seen {
  readonly token: string | null
  readonly env: Readonly<Record<string, string>>
  /** `ps eww` of the process, `null` where there is no `ps`. */
  readonly ps: string | null
}

/**
 * Starts `accessProbe.ts` as the command starts a server (`startServer`), and gives what it got:
 * the token it read with the server's `takeAccessToken`, its environment, and what `ps` shows.
 */
const probe = async (given: { sandbox: boolean; token: string; ipc?: boolean }): Promise<Seen> => {
  const folder = mkdtempSync(join(tmpdir(), "daive-access-probe-"))
  const out = join(folder, "seen.json")
  const child = startServer({
    args: [fileURLToPath(new URL("./accessProbe.ts", import.meta.url)), out],
    sandbox: given.sandbox,
    ambient: { PATH: process.env.PATH },
    said: { DAIVE_PROJECT: folder },
    token: given.token,
    keeper: null,
    ipc: given.ipc ?? false,
  })
  const exited = new Promise<void>((done) => child.on("exit", () => done()))
  try {
    for (let waited = 0; !existsSync(out); waited += 50) {
      if (waited > 20_000 || child.exitCode !== null) throw new Error("the probe wrote nothing")
      await new Promise((done) => setTimeout(done, 50))
    }
    const read = JSON.parse(readFileSync(out, "utf8")) as Omit<Seen, "ps">
    const ps =
      process.platform === "win32"
        ? null
        : execFileSync("ps", ["eww", "-o", "command=", "-p", String(child.pid)], {
            encoding: "utf8",
          })
    return { ...read, ps }
  } finally {
    child.kill("SIGTERM")
    await exited
    rmSync(folder, { recursive: true, force: true })
  }
}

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
