import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { BridgeType } from "./bridge.ts"
import type { KeeperCode } from "./code.ts"
import {
  type BrokeredRequest,
  type Caller,
  GestureRefused,
  KeeperCore,
  MASK,
  RefusedError,
  type SecretGesture,
  serveKeeper,
  storageIn,
} from "./index.ts"

const PHRASE = "correct horse battery"
const VALUE = "glpat-9f8e7d6c5b4a"
const COST = { N: 2 ** 10, r: 8, p: 1 }

const cleanups: Array<() => unknown> = []
afterEach(async () => {
  for (const clean of cleanups.splice(0).toReversed()) await clean()
})

const home = () => {
  const folder = mkdtempSync(join(tmpdir(), "daive-keeper-"))
  cleanups.push(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

const codeOf = (
  digests: () => Record<string, string> = () => ({ "keeper/main.ts": "a" }),
  types: ReadonlyArray<BridgeType> = [],
): KeeperCode => ({
  digests,
  load: async () => new Map(types.map((type) => [`fake/${type.type}`, type])),
})

const coreIn = (folder: string, more: Partial<ConstructorParameters<typeof KeeperCore>[0]> = {}) =>
  new KeeperCore({
    storage: storageIn(folder),
    code: codeOf(),
    page: () => null,
    cost: COST,
    ...more,
  })

const service = async (
  answer: (request: IncomingMessage) => {
    readonly status?: number
    readonly headers?: Record<string, string>
    readonly body?: string
  },
) => {
  const server: Server = createServer((request, response) => {
    const { status = 200, headers = {}, body = "" } = answer(request)
    response.writeHead(status, headers)
    response.end(body)
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  cleanups.push(() => {
    server.closeAllConnections()
    server.close()
  })
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const secret = (more: Partial<SecretGesture>): SecretGesture => ({
  owner: "mine",
  name: "ACME_TOKEN",
  value: VALUE,
  from: null,
  destinations: [],
  claude: false,
  ask: false,
  ...more,
})

const request = (url: string, caller: Caller, more: Partial<BrokeredRequest> = {}) => ({
  caller,
  method: "GET",
  url,
  headers: { authorization: "Bearer {{ACME_TOKEN}}" },
  ...more,
})

const signal = new AbortController().signal
const claude: Caller = { kind: "claude", confirmed: false }
const script = (digest = "d1", confirmed = false): Caller => ({
  kind: "code",
  user: "script:deploy",
  digest,
  confirmed,
})

const refusalOf = async (act: () => unknown) => {
  try {
    await act()
  } catch (error) {
    if (error instanceof RefusedError) return error.refusal.code
    throw error
  }
  return null
}

describe("the vault", () => {
  it("writes neither a value nor a name in clear, in a file for me alone", async () => {
    const folder = home()
    const core = coreIn(folder)
    await core.create(PHRASE)
    await core.setSecret(PHRASE, secret({ destinations: ["https://api.acme.com/v1"] }))
    const text = readFileSync(join(folder, "secrets.vault.json"), "utf8")
    expect(text).not.toContain(VALUE)
    expect(text).not.toContain("ACME_TOKEN")
    expect(statSync(join(folder, "secrets.vault.json")).mode & 0o777).toBe(0o600)
    expect(JSON.stringify(core.state())).not.toContain(VALUE)
    expect(core.state().secrets[0]?.destinations).toEqual(["https://api.acme.com"])
  })

  it("opens with my passphrase only, and starts locked", async () => {
    const folder = home()
    const first = coreIn(folder)
    await first.create(PHRASE)
    await first.setSecret(PHRASE, secret({}))
    const again = coreIn(folder)
    expect(again.state()).toMatchObject({ lock: "locked", secrets: [] })
    await expect(again.unlock("another phrase here")).rejects.toThrow(GestureRefused)
    expect(again.state().lock).toBe("locked")
    await again.unlock(PHRASE)
    expect(again.state().secrets.map((one) => one.name)).toEqual(["ACME_TOKEN"])
  })

  it("asks for the passphrase again at every gesture that is not locking", async () => {
    const core = coreIn(home())
    await core.create(PHRASE)
    await expect(core.setSecret("another phrase here", secret({}))).rejects.toThrow(GestureRefused)
    expect(core.state().secrets).toEqual([])
    core.lock()
    expect(core.state().lock).toBe("locked")
  })

  it("changes its passphrase without losing what is inside", async () => {
    const folder = home()
    const core = coreIn(folder)
    await core.create(PHRASE)
    await core.setSecret(PHRASE, secret({}))
    await core.changePhrase(PHRASE, "a whole new phrase")
    const again = coreIn(folder)
    await expect(again.unlock(PHRASE)).rejects.toThrow(GestureRefused)
    await again.unlock("a whole new phrase")
    expect(again.state().secrets).toHaveLength(1)
  })

  it("takes in what an earlier Daive kept in clear, and deletes it", async () => {
    const folder = home()
    const plain = join(folder, "secrets.json")
    writeFileSync(
      plain,
      JSON.stringify({
        version: 1,
        secrets: { gitlab: { token: { value: VALUE, updatedAt: 5 } } },
      }),
    )
    const core = coreIn(folder)
    expect(core.state()).toMatchObject({ lock: "new", plain: true })
    await core.create(PHRASE)
    expect(core.state()).toMatchObject({
      plain: false,
      secrets: [{ owner: "gitlab", name: "token", destinations: [] }],
    })
    expect(() => statSync(plain)).toThrow()
  })

  it("never writes over a vault it cannot read", async () => {
    const folder = home()
    writeFileSync(join(folder, "secrets.vault.json"), '{"version":2}')
    const core = coreIn(folder)
    expect(core.state().lock).toBe("locked")
    await expect(core.create(PHRASE)).rejects.toThrow(GestureRefused)
    expect(readFileSync(join(folder, "secrets.vault.json"), "utf8")).toBe('{"version":2}')
  })

  it("shows the code that changed before it opens, and again when it changes meanwhile", async () => {
    const folder = home()
    await coreIn(folder).create(PHRASE)
    let digest = "b"
    const core = coreIn(folder, { code: codeOf(() => ({ "keeper/main.ts": digest })) })
    const seen = JSON.stringify(core.state().codeChanges)
    expect(core.state().codeChanges).toEqual([{ file: "keeper/main.ts", change: "changed" }])
    digest = "c"
    // The list reads the same, so the new code is what is kept: nothing else to show.
    await core.unlock(PHRASE, seen)
    expect(
      coreIn(folder, { code: codeOf(() => ({ "keeper/main.ts": "c" })) }).state().codeChanges,
    ).toEqual([])
  })
})

describe("a request that names a secret", () => {
  const opened = async (gesture: Partial<SecretGesture>) => {
    const core = coreIn(home())
    await core.create(PHRASE)
    await core.setSecret(PHRASE, secret(gesture))
    return core
  }

  it("leaves with the value, and its answer comes back without it", async () => {
    let received: string | undefined
    const url = await service((asked) => {
      received = asked.headers.authorization
      return { headers: { "x-echo": VALUE }, body: `you sent ${VALUE}` }
    })
    const core = await opened({ destinations: [url], claude: true })
    const answer = await core.send(request(`${url}/me`, claude), null, signal)
    expect(received).toBe(`Bearer ${VALUE}`)
    expect(answer.body.toString()).toBe(`you sent ${MASK}`)
    expect(answer.headers["x-echo"]).toBe(MASK)
  })

  it("encodes a Basic account itself, and hides it encoded too", async () => {
    const expected = Buffer.from(`me:${VALUE}`).toString("base64")
    const url = await service((asked) => ({ body: asked.headers.authorization ?? "" }))
    const core = await opened({ destinations: [url], claude: true })
    const answer = await core.send(
      request(url, claude, { headers: { authorization: "Basic me:{{ACME_TOKEN}}" } }),
      null,
      signal,
    )
    expect(answer.body.toString()).toBe(`Basic ${MASK}`)
    expect(answer.body.toString()).not.toContain(expected)
  })

  it("goes to no address but those I accepted", async () => {
    const core = await opened({ destinations: ["https://api.acme.com"], claude: true })
    const judged = (url: string) => refusalOf(() => core.judge(request(url, claude)))
    expect(await judged("https://api.acme.com/x")).toBeNull()
    expect(await judged("https://api.acme.com:8443/x")).toBe("destination")
    expect(await judged("https://evil.acme.com/x")).toBe("destination")
    expect(await judged("http://api.acme.com/x")).toBe("insecure")
    expect(await judged("https://api.acme.com@evil.com/")).toBe("bad-request")
    expect(await judged("https://api.acme.com/?t={{ACME_TOKEN}}")).toBe("placement")
    expect(await judged("https://api.acme.com/?t=%7B%7BACME_TOKEN%7D%7D")).toBe("placement")
    // Neither a script nor Claude puts an address one click away from me.
    expect(core.state().pending).toEqual([])
  })

  it("asks me for the address a plugin's settings name", async () => {
    const core = await opened({ owner: "gitlab", name: "token" })
    const asked = request(
      "https://gitlab.acme.com/api",
      { kind: "plugin", id: "gitlab" },
      {
        headers: { authorization: "Bearer {{token}}" },
      },
    )
    expect(await refusalOf(() => core.judge(asked))).toBe("destination")
    const [pending] = core.state().pending
    expect(pending).toEqual({ owner: "gitlab", name: "token", origin: "https://gitlab.acme.com" })
    if (pending !== undefined) await core.acceptDestination(PHRASE, pending)
    expect(core.judge(asked)).toBe("free")
    expect(core.state().pending).toEqual([])
    // Another plugin does not reach it by its name.
    expect(
      await refusalOf(() => core.judge({ ...asked, caller: { kind: "plugin", id: "linear" } })),
    ).toBe("unknown-secret")
  })

  it("follows a redirect to another origin without the secret, and never a write", async () => {
    const seen: Array<string | undefined> = []
    const other = await service((asked) => {
      seen.push(asked.headers.authorization)
      return { body: "there" }
    })
    const url = await service(() => ({ status: 307, headers: { location: `${other}/file` } }))
    const core = await opened({ destinations: [url], claude: true })
    const read = await core.send(request(url, claude), null, signal)
    expect(read.body.toString()).toBe("there")
    const write = await core.send(
      request(url, { kind: "claude", confirmed: true }, { method: "POST" }),
      Buffer.from("x"),
      signal,
    )
    expect(write.status).toBe(307)
    expect(seen).toEqual([undefined])
  })

  it("lets Claude read once I ticked it, and asks for every write", async () => {
    const closed = await opened({ destinations: ["https://api.acme.com"] })
    const get = request("https://api.acme.com/x", claude)
    expect(await refusalOf(() => closed.judge(get))).toBe("not-for-claude")
    const core = await opened({ destinations: ["https://api.acme.com"], claude: true })
    expect(core.judge(get)).toBe("free")
    expect(core.judge({ ...get, method: "DELETE" })).toBe("ask")
    expect(await refusalOf(() => core.send({ ...get, method: "DELETE" }, null, signal))).toBe(
      "confirm",
    )
    const always = await opened({
      destinations: ["https://api.acme.com"],
      claude: true,
      ask: true,
    })
    expect(always.judge(get)).toBe("ask")
  })

  it("lets a script do what I approved, as it was, and asks for the rest", async () => {
    const core = await opened({ destinations: ["https://api.acme.com"] })
    const get = (caller: Caller) => request("https://api.acme.com/x", caller)
    const post = (path: string, digest?: string) =>
      request(`https://api.acme.com${path}`, script(digest), { method: "POST" })
    expect(core.judge(get(script()))).toBe("ask")
    core.requestUse({
      user: "script:deploy",
      digest: "d1",
      secrets: ["ACME_TOKEN"],
      writes: ["POST https://api.acme.com/deploys/*/start"],
    })
    await core.approveUse(PHRASE, "script:deploy", "d1")
    expect(core.judge(get(script()))).toBe("free")
    expect(core.judge(post("/deploys/12/start?dry=1"))).toBe("free")
    expect(core.judge(post("/deploys/12/stop"))).toBe("ask")
    expect(core.judge(post("/deploys/12/13/start"))).toBe("ask")
    expect(core.judge(get(script("d2")))).toBe("ask")
    expect(core.judge(post("/deploys/12/start", "d2"))).toBe("ask")
  })

  it("is cut when I lock the vault", async () => {
    const server = createServer(() => undefined)
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    cleanups.push(() => {
      server.closeAllConnections()
      server.close()
    })
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const core = await opened({ destinations: [url], claude: true })
    const arrived = new Promise((done) => server.once("request", done))
    const sent = refusalOf(() => core.send(request(url, claude), null, signal))
    await arrived
    core.lock()
    expect(await sent).toBe("locked")
  })
})

describe("a bridge", () => {
  const bridge = (read: () => { value: string } | { problem: "missing" | "unreachable" }) => {
    let reads = 0
    const type: BridgeType = {
      type: "keep",
      label: "Keep",
      fields: [
        { name: "url", label: "Address" },
        { name: "password", label: "Password", secret: true },
      ],
      reference: { label: "Name", help: "" },
      open: () => ({
        read: async () => {
          reads++
          return read()
        },
        test: async () => ({ problem: null }),
      }),
    }
    return { type, reads: () => reads }
  }

  const withBridge = async (type: BridgeType, url: string, folder = home()) => {
    const core = coreIn(folder, { code: codeOf(undefined, [type]) })
    await core.create(PHRASE)
    await core.addBridge(PHRASE, "fake/keep", "", { url: "https://keep", password: "opensesame" })
    const id = core.state().bridges[0]?.id ?? ""
    await core.setSecret(
      PHRASE,
      secret({
        value: null,
        from: { bridge: id, reference: "a/B" },
        destinations: [url],
        claude: true,
      }),
    )
    return core
  }

  it("gives a value that is never written, and read again when the service refuses it", async () => {
    let good = "first-value"
    const url = await service((asked) =>
      asked.headers.authorization === `Bearer ${good}` ? { body: "ok" } : { status: 401 },
    )
    const { type, reads } = bridge(() => ({ value: good }))
    const folder = home()
    const core = await withBridge(type, url, folder)
    expect((await core.send(request(url, claude), null, signal)).status).toBe(200)
    expect((await core.send(request(url, claude), null, signal)).status).toBe(200)
    expect(reads()).toBe(1)
    good = "second-value"
    expect((await core.send(request(url, claude), null, signal)).status).toBe(200)
    expect(reads()).toBe(2)
    expect(JSON.stringify(core.state())).not.toMatch(/first-value|second-value|opensesame/)
  })

  it("says why there is no value, and forgets the one it gave", async () => {
    let gives: { value: string } | { problem: "missing" | "unreachable" } = { problem: "missing" }
    const url = await service(() => ({ body: "ok" }))
    const core = await withBridge(bridge(() => gives).type, url)
    expect(await refusalOf(() => core.send(request(url, claude), null, signal))).toBe("bridge")
    expect(core.state().secrets[0]?.problem).toBe("missing")
    gives = { value: "short" }
    expect(await refusalOf(() => core.send(request(url, claude), null, signal))).toBe("bridge")
    expect(core.state().secrets[0]?.problem).toBe("unusable")
  })
})

describe("the page", () => {
  const served = async (theatre = false) => {
    const core = coreIn(home(), { theatre })
    await core.start()
    const server = await serveKeeper({ core, port: 0, key: "the-key" })
    cleanups.push(() => server.close())
    const at = `http://127.0.0.1:${server.port}`
    const post = (path: string, form: Record<string, string>, origin = at) =>
      fetch(`${at}${path}`, {
        method: "POST",
        headers: { origin },
        body: new URLSearchParams(form),
      })
    return { core, at, post }
  }

  it("creates the vault and keeps a secret, whose value it never shows", async () => {
    const { core, at, post } = await served()
    expect(await (await fetch(at)).text()).toContain("Choose a passphrase")
    await post("/create", { next: PHRASE, again: PHRASE })
    const text = await (
      await post("/secrets/set", {
        phrase: PHRASE,
        owner: "mine",
        name: "ACME_TOKEN",
        value: VALUE,
        destinations: "https://api.acme.com",
      })
    ).text()
    expect(text).toContain("ACME_TOKEN is in the vault.")
    expect(text).not.toContain(VALUE)
    expect(core.state().secrets).toHaveLength(1)
  })

  it("answers no other page, and no program without the key", async () => {
    const { core, at, post } = await served(true)
    expect((await post("/lock", {}, "http://localhost:1")).status).toBe(403)
    expect(core.state().lock).toBe("open")
    expect((await fetch(`${at}/server/state`)).status).toBe(403)
    expect(
      (await fetch(`${at}/server/state`, { headers: { authorization: "Bearer other" } })).status,
    ).toBe(403)
  })

  it("escapes what its address gives", async () => {
    const { at } = await served(true)
    const text = await (await fetch(`${at}/?name=%22%3E%3Cscript%3E`)).text()
    expect(text).not.toContain("<script>")
  })
})
