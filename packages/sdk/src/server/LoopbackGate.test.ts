import { assert, describe, it } from "@effect/vitest"
import {
  admittedCookies,
  GATE_HEADERS,
  type GateRequest,
  type GateRules,
  passOf,
  responseHeadersOf,
} from "./LoopbackGate.ts"

const SECRET = "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmE"
const RULES: GateRules = { port: 4567, secret: SECRET, cookies: ["vscode-*", "code-server*"] }

/** A plain read of the door's own page, as a browser sends it. */
const read = (change: Partial<GateRequest> = {}): GateRequest => ({
  method: "GET",
  url: `/${SECRET}/index.html`,
  headers: { host: "127.0.0.1:4567" },
  websocket: false,
  ...change,
})

const statusOf = (request: GateRequest) => {
  const decision = passOf(request, RULES)
  return decision._tag === "Refused" ? decision.status : 200
}

describe("passOf", () => {
  it("lets a read of the secret path through, the prefix stripped and the host kept", () => {
    const decision = passOf(read({ url: `/${SECRET}/static/app.js?v=1` }), RULES)
    assert.deepStrictEqual(decision, {
      _tag: "Passed",
      path: "/static/app.js?v=1",
      headers: { host: "127.0.0.1:4567" },
    })
    assert.strictEqual(statusOf(read({ headers: { host: "localhost:4567" } })), 200)
    assert.strictEqual(statusOf(read({ headers: { host: "LOCALHOST:4567" } })), 200)
    assert.strictEqual(statusOf(read({ method: "HEAD" })), 200)
    const root = passOf(read({ url: `/${SECRET}/` }), RULES)
    assert.strictEqual(root._tag === "Passed" ? root.path : null, "/")
  })

  const cases: ReadonlyArray<readonly [string, GateRequest, 403 | 404]> = [
    ["no Host", read({ headers: {} }), 403],
    ["a Host of another name (DNS rebinding)", read({ headers: { host: "evil.test:4567" } }), 403],
    ["a Host of another port", read({ headers: { host: "127.0.0.1:4568" } }), 403],
    ["a Host without its port", read({ headers: { host: "127.0.0.1" } }), 403],
    ["two Hosts", read({ headers: { host: ["127.0.0.1:4567", "127.0.0.1:4567"] } }), 403],
    ["no secret", read({ url: "/index.html" }), 404],
    ["the root alone", read({ url: "/" }), 404],
    ["the secret without its slash", read({ url: `/${SECRET}` }), 404],
    ["the secret followed by a query", read({ url: `/${SECRET}?a=1` }), 404],
    ["a wrong secret", read({ url: `/${SECRET.slice(0, -1)}x/index.html` }), 404],
    ["a secret one character short", read({ url: `/${SECRET.slice(1)}/index.html` }), 404],
    ["a secret one character long", read({ url: `/${SECRET}a/index.html` }), 404],
    ["//<secret>", read({ url: `//${SECRET}/index.html` }), 404],
    ["a path that climbs with ..", read({ url: `/${SECRET}/../index.html` }), 404],
    ["a path that climbs with an encoded ..", read({ url: `/${SECRET}/a/%2e%2E/b` }), 404],
    ["a path with a . segment", read({ url: `/${SECRET}/./index.html` }), 404],
    ["a path that reaches the secret by ..", read({ url: `/x/../${SECRET}/index.html` }), 404],
    ["an absolute target", read({ url: `http://127.0.0.1:4567/${SECRET}/` }), 404],
    ["a WebSocket without Origin", read({ websocket: true }), 403],
    [
      "a WebSocket from the origin of another port",
      read({
        websocket: true,
        headers: { host: "127.0.0.1:4567", origin: "http://127.0.0.1:5173" },
      }),
      403,
    ],
    [
      "a WebSocket from the other name of the door",
      read({
        websocket: true,
        headers: { host: "127.0.0.1:4567", origin: "http://localhost:4567" },
      }),
      403,
    ],
    ["a POST without Origin", read({ method: "POST" }), 403],
    [
      "a PUT from another site",
      read({ method: "PUT", headers: { host: "127.0.0.1:4567", origin: "https://evil.test" } }),
      403,
    ],
    [
      "a wrong secret from the right origin",
      read({
        method: "POST",
        url: "/nope/",
        headers: { host: "127.0.0.1:4567", origin: "http://127.0.0.1:4567" },
      }),
      404,
    ],
  ]
  for (const [name, request, status] of cases) {
    it(`refuses ${name} with ${status}`, () => {
      assert.deepStrictEqual(passOf(request, RULES), { _tag: "Refused", status })
    })
  }

  it("lets a WebSocket or a write through from the door's own origin", () => {
    const own = { host: "127.0.0.1:4567", origin: "http://127.0.0.1:4567" }
    assert.strictEqual(statusOf(read({ websocket: true, headers: own })), 200)
    assert.strictEqual(statusOf(read({ method: "POST", headers: own })), 200)
    assert.strictEqual(
      statusOf(
        read({
          method: "DELETE",
          headers: { host: "localhost:4567", origin: "http://localhost:4567" },
        }),
      ),
      200,
    )
  })

  it("passes only the cookies the plugin admits", () => {
    const decision = passOf(
      read({
        headers: {
          host: "127.0.0.1:4567",
          cookie: "vscode-tkn=1; daive=2; code-server-session=3;  other-vscode-x=4",
        },
      }),
      RULES,
    )
    assert.deepStrictEqual(decision._tag === "Passed" ? decision.headers : null, {
      host: "127.0.0.1:4567",
      cookie: "vscode-tkn=1; code-server-session=3",
    })
    const none = passOf(read({ headers: { host: "127.0.0.1:4567", cookie: "daive=2" } }), RULES)
    assert.deepStrictEqual(none._tag === "Passed" ? none.headers : null, {
      host: "127.0.0.1:4567",
    })
    assert.strictEqual(admittedCookies(["a=1", "vscode-b=2; c=3"], ["vscode-*"]), "vscode-b=2")
    assert.strictEqual(admittedCookies("a.b=1; ab=2", ["a.b"]), "a.b=1")
    assert.strictEqual(admittedCookies("vscode-a=1", []), undefined)
  })
})

describe("responseHeadersOf", () => {
  it("sets no-referrer and adds the door's frame-ancestors to the service's own policy", () => {
    assert.deepStrictEqual(responseHeadersOf({ "content-type": "text/html" }), {
      "content-type": "text/html",
      ...GATE_HEADERS,
    })
    assert.deepStrictEqual(
      responseHeadersOf({
        "Content-Security-Policy": "default-src 'self'",
        "referrer-policy": "unsafe-url",
      }),
      {
        "content-security-policy": [
          "default-src 'self'",
          "frame-ancestors http://127.0.0.1:* http://localhost:*",
        ],
        "referrer-policy": "no-referrer",
      },
    )
  })
})
