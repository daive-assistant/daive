import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { infisical, referenceOf } from "../src/runtime/infisical.ts"

type Answer = readonly [status: number, body: unknown]

const closing: Array<() => void> = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
})

/** An Infisical that answers `login` and `read`, and tells what it was asked. */
const service = async (
  login: (attempt: number) => Answer,
  read: (request: IncomingMessage) => Answer,
) => {
  const asked: Array<string> = []
  let logins = 0
  const server = createServer((request, response) => {
    asked.push(`${request.method} ${request.url} ${request.headers.authorization ?? ""}`.trim())
    request.resume()
    const [status, body] = request.method === "POST" ? login(++logins) : read(request)
    response.writeHead(status, { "content-type": "application/json", location: "/elsewhere" })
    response.end(JSON.stringify(body))
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  closing.push(() => server.close())
  const settings = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    projectId: "p1",
    clientId: "id",
    clientSecret: "secret",
  }
  return { bridge: infisical.open(settings), asked, logins: () => logins }
}

const signal = AbortSignal.timeout(10_000)
const opened = (n: number): Answer => [200, { accessToken: `t${n}`, expiresIn: 7200 }]
const gives = (secretValue: string): Answer => [200, { secret: { secretValue } }]

describe("the bridge to Infisical", () => {
  it("names a secret by its environment, its folder and its name", () => {
    assert.deepStrictEqual(referenceOf("dev/daive/ci/TOKEN"), {
      environment: "dev",
      folder: "/daive/ci",
      name: "TOKEN",
    })
    assert.strictEqual(referenceOf("dev/TOKEN")?.folder, "/")
    assert.isNull(referenceOf("TOKEN"))
  })

  it("takes an address over https only, but on this machine", () => {
    const check = (url: string) => infisical.check({ url })
    assert.isNull(check("https://app.infisical.com"))
    assert.isNull(check("https://secrets.acme.com/infisical/"))
    assert.isNull(check("http://127.0.0.1:8080"))
    for (const wrong of ["http://infisical.acme.com", "acme", "https://a:b@acme.com", ""]) {
      assert.isString(check(wrong), wrong)
    }
  })

  it("logs in once for reads that come together, and asks for one secret at a time", async () => {
    const { bridge, asked, logins } = await service(opened, () => gives("value-1"))
    const reads = await Promise.all([
      bridge.read("dev/daive/TOKEN", signal),
      bridge.read("dev/daive/TOKEN", signal),
    ])
    assert.deepStrictEqual(reads, [{ value: "value-1" }, { value: "value-1" }])
    assert.strictEqual(logins(), 1)
    assert.strictEqual(
      asked[1],
      "GET /api/v4/secrets/TOKEN?projectId=p1&environment=dev&secretPath=%2Fdaive Bearer t1",
    )
  })

  it("logs in again once when its session ended, never twice", async () => {
    const ended = await service(opened, (request) =>
      request.headers.authorization === "Bearer t1" ? [401, {}] : gives("value-2"),
    )
    assert.deepStrictEqual(await ended.bridge.read("dev/TOKEN", signal), { value: "value-2" })
    const never = await service(opened, () => [401, {}])
    assert.deepStrictEqual(await never.bridge.read("dev/TOKEN", signal), { problem: "refused" })
    assert.strictEqual(never.logins(), 2)
  })

  it("asks no more with credentials that were refused, until I test them", async () => {
    let good = false
    const { bridge, logins } = await service(
      (n) => (good ? opened(n) : [401, {}]),
      () => gives("value-3"),
    )
    for (const _ of [1, 2, 3]) {
      assert.deepStrictEqual(await bridge.read("dev/TOKEN", signal), { problem: "refused" })
    }
    assert.strictEqual(logins(), 1)
    good = true
    assert.deepStrictEqual(await bridge.test(signal), { problem: null })
    assert.deepStrictEqual(await bridge.read("dev/TOKEN", signal), { value: "value-3" })
  })

  it("says what went wrong, and follows no redirect", async () => {
    const answers: ReadonlyArray<readonly [Answer, string]> = [
      [[404, {}], "missing"],
      [[403, {}], "refused"],
      [[429, {}], "unreachable"],
      [[500, {}], "unreachable"],
      [[200, { secret: { secretValue: "<hidden>", secretValueHidden: true } }], "refused"],
      [[200, {}], "unreachable"],
    ]
    for (const [answer, problem] of answers) {
      const { bridge } = await service(opened, () => answer)
      const said = await bridge.read("dev/TOKEN", signal)
      assert.strictEqual("problem" in said ? said.problem : null, problem, `${answer[0]}`)
    }
    const { bridge } = await service(opened, () => [302, {}])
    assert.deepStrictEqual(await bridge.read("dev/TOKEN", signal), { problem: "unreachable" })
  })
})
