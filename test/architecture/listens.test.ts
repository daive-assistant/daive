import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import { pluginsWithManifest } from "./layout.ts"
import {
  LISTEN_MESSAGE,
  listensIn,
  listensJudged,
  listenViolations,
  SERVER_MESSAGE,
  TOOL_SOCKET,
} from "./listens.rules.ts"
import { readRepoFile, sourcesOf } from "./scan.ts"

describe("a plugin's listens", () => {
  const sources = sourcesOf(...pluginsWithManifest().map((folder) => `${folder}/src`))

  it("are read in every plugin's server side, the scripts' Unix socket included (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(listensJudged(sources)), [])
  })

  it("are on a Unix socket alone in the repository, the scripts' ToolSocket let through", () => {
    assert.isAbove(listensIn(readRepoFile(TOOL_SOCKET)), 0)
    assert.deepStrictEqual(
      listenViolations(sources).map((v) => `${v.path}:${v.line}: ${v.message}`),
      [],
    )
  })
})

describe("the listen rule", () => {
  const SERVER = "plugins/demo/src/server/adapters/Preview.ts"
  const check = (text: string, path = SERVER) =>
    listenViolations([{ path, text }]).map((v) => `${v.line}: ${v.message}`)

  it("refuses a listen on a port, in every form, with its line", () => {
    for (const listen of [
      `server.listen(3000)`,
      `server.listen(0, "127.0.0.1")`,
      `server.listen(port, "127.0.0.1", () => {})`,
      `server.listen(options.port)`,
      `server.listen({ port: 0, host: "127.0.0.1" })`,
      `server.listen({ path: socket, port: 1 })`,
      `server.listen()`,
      `server.listen("3000")`,
      `app . listen (8080)`,
      `server.listen(pathOf(here))`,
    ]) {
      assert.deepStrictEqual(check(`import { createServer } from "node:http"\n${listen}`), [
        `2: ${LISTEN_MESSAGE}`,
      ])
    }
    assert.deepStrictEqual(
      check(`const live = NodeHttpServer.layer(createServer, { port: 4000 })`),
      [`1: ${SERVER_MESSAGE}`],
    )
  })

  it("lets a Unix socket through, named as one", () => {
    for (const listen of [
      `server.listen(socketPath, () => resume())`,
      `server.listen(this.socket)`,
      `server.listen(paths.editorSock)`,
      `server.listen(options?.pipe)`,
      `server.listen({ path: socketPath, readableAll: false })`,
      `server.listen("/tmp/daive/editor.sock")`,
      `server.listen(\`\${folder}/editor.sock\`)`,
    ]) {
      assert.deepStrictEqual(check(listen), [], listen)
    }
  })

  it("reads code alone, and a plugin's server side alone", () => {
    assert.deepStrictEqual(check(`// server.listen(3000)\nconst text = "server.listen(3000)"`), [])
    assert.deepStrictEqual(check(`server.listen(3000)`, "plugins/demo/src/server/a.test.ts"), [])
    for (const elsewhere of [
      "plugins/demo/src/runtime/main.ts",
      "plugins/demo/src/sandbox/remote.ts",
      "packages/core/src/server/platform/LoopbackGates.ts",
    ]) {
      assert.deepStrictEqual(check(`server.listen(3000)`, elsewhere), [], elsewhere)
    }
    assert.lengthOf(check(`server.listen(3000)`, "examples/x/plugins/y/src/server/index.ts"), 1)
  })

  it("fails idle when no server side or no Unix socket is left to judge", () => {
    assert.deepStrictEqual(
      idleRules(listensJudged([])).map((line) => line.split(":")[0]),
      ["listens", "listens, a Unix socket"],
    )
  })
})
