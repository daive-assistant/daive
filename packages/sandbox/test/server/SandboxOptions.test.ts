import { assert, describe, it } from "@effect/vitest"
import { DEFAULT_PACE_MS, parseSandboxCommand, SandboxUsageError } from "../../src/server/index.ts"

describe("parseSandboxCommand", () => {
  it("starts a sandbox on a temporary home, a free port, the empty seed and the default pace", () => {
    assert.deepStrictEqual(parseSandboxCommand([]), {
      _tag: "Serve",
      options: {
        port: 0,
        home: null,
        keep: false,
        json: false,
        webDist: null,
        webPort: null,
        vaultPort: 0,
        seed: "empty",
        pace: DEFAULT_PACE_MS,
        restartFile: null,
      },
    })
  })

  it("reads every option", () => {
    assert.deepStrictEqual(
      parseSandboxCommand([
        "--port",
        "7901",
        "--home",
        "/h",
        "--keep",
        "--json",
        "--web-dist",
        "/w",
        "--web-port",
        "9901",
        "--vault-port",
        "9902",
        "--seed",
        "ready",
        "--pace",
        "0",
        "--restart-file",
        "/r.json",
      ]),
      {
        _tag: "Serve",
        options: {
          port: 7901,
          home: "/h",
          keep: true,
          json: true,
          webDist: "/w",
          webPort: 9901,
          vaultPort: 9902,
          seed: "ready",
          pace: 0,
          restartFile: "/r.json",
        },
      },
    )
  })

  it("sends a cue, to the sandbox at an address or to the one a launcher wrote down", () => {
    assert.deepStrictEqual(parseSandboxCommand(["happen", "visitor", "--args", '{"name":"Ada"}']), {
      _tag: "Happen",
      options: { cue: "visitor", args: '{"name":"Ada"}', url: null, state: null, accessFile: null },
    })
    assert.deepStrictEqual(
      parseSandboxCommand(["happen", "--state", ".daive-sandbox.json", "greeter/visitor"]),
      {
        _tag: "Happen",
        options: {
          cue: "greeter/visitor",
          args: null,
          url: null,
          state: ".daive-sandbox.json",
          accessFile: null,
        },
      },
    )
    assert.deepStrictEqual(
      parseSandboxCommand([
        "happen",
        "a",
        "--url",
        "http://localhost:1",
        "--access-file",
        "/run/access",
      ]),
      {
        _tag: "Happen",
        options: {
          cue: "a",
          args: null,
          url: "http://localhost:1",
          state: null,
          accessFile: "/run/access",
        },
      },
    )
  })

  it("refuses what it does not understand", () => {
    for (const args of [
      ["--seed", "../full"],
      ["--port", "-1"],
      ["--port", "70000"],
      ["--web-port", "0"],
      ["--pace", "fast"],
      ["--language", "en"],
      ["--plugins", "greeter"],
      ["--nope"],
      ["--args", "{}"],
      ["serve"],
      ["happen"],
      ["happen", "a", "b"],
      ["happen", "a", "--url", "http://localhost:1", "--state", "f"],
      ["happen", "a", "--state", "f", "--access-file", "/run/access"],
      ["--access-file", "/run/access"],
    ]) {
      assert.throws(() => parseSandboxCommand(args), SandboxUsageError, undefined, args.join(" "))
    }
  })
})
