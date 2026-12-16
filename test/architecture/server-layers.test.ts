import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import { exists, findCycle, foldersIn, sourcesOf } from "./scan.ts"
import {
  APP,
  CONTEXTS,
  layerViolations,
  OUTSIDE,
  ROOT_FOLDERS,
  SRC,
  serverLayersJudged,
} from "./server-layers.rules.ts"

describe("the layers of the server", () => {
  const sources = sourcesOf(SRC)

  it("reads the server's sources", () => {
    assert.isAbove(sources.length, 5)
  })

  it("leaves its folder for files that are there", () => {
    for (const file of OUTSIDE) assert.isTrue(exists(file), file)
  })

  it("judge a file in every context of the table, in app/ and at the roots (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(serverLayersJudged(sources)), [])
  })

  it("keep each context in its layers, and the contexts in their graph", () => {
    assert.deepStrictEqual(
      layerViolations(sources).map((v) => `${v.path}:${v.line}: ${v.message}`),
      [],
    )
  })

  it("declares a graph without a loop, over folders that are all declared", () => {
    const graph = new Map(Object.entries(CONTEXTS).map(([name, deps]) => [name, new Set(deps)]))
    assert.isUndefined(findCycle(graph))
    for (const deps of Object.values(CONTEXTS)) {
      for (const dep of deps) assert.property(CONTEXTS, dep)
    }
    const declared = new Set([...Object.keys(CONTEXTS), APP, ...ROOT_FOLDERS])
    for (const folder of foldersIn(SRC)) assert.isTrue(declared.has(folder), `${SRC}/${folder}`)
  })
})

describe("the server layers reject", () => {
  const check = (files: Record<string, string>) =>
    layerViolations(
      Object.entries(files).map(([path, text]) => ({ path: `${SRC}/${path}`, text })),
    ).map((v) => v.message)
  const ok = (files: Record<string, string>) => assert.deepStrictEqual(check(files), [])

  const index = (context: string) => [`${context}/index.ts`, `export {}`] as const

  it("an unknown folder", () => {
    assert.match(check({ "mystery/a.ts": `export {}` })[0] ?? "", /is not a context/)
  })

  it("a context of the table whose folder does not exist, and a src/ that moved", () => {
    const tree = [
      ...Object.keys(CONTEXTS).map((context) => `${SRC}/${context}/index.ts`),
      `${SRC}/${APP}/makeApp.ts`,
      `${SRC}/main.ts`,
      ...ROOT_FOLDERS.map((folder) => `${SRC}/${folder}/a.ts`),
    ].map((path) => ({ path, text: "" }))
    assert.deepStrictEqual(idleRules(serverLayersJudged(tree)), [])

    const [message, ...others] = idleRules(
      serverLayersJudged(tree.filter((one) => !one.path.startsWith(`${SRC}/plugins/`))),
    )
    assert.deepStrictEqual(others, [])
    assert.match(
      message ?? "",
      /^the layers of the server, the context plugins \(packages\/core\/src\/server\/plugins\): judged nothing/,
    )

    const moved = tree.map((one) => ({
      ...one,
      path: one.path.replace("/src/server/", "/src/backend/"),
    }))
    assert.strictEqual(
      idleRules(serverLayersJudged(moved)).length,
      Object.keys(CONTEXTS).length + 2 + ROOT_FOLDERS.length,
    )
  })

  it("a domain that does something", () => {
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/domain/a.ts": `import { Effect } from "effect"\nexport const a = Effect.succeed(1)`,
      })[0] ?? "",
      /domain\/ is pure/,
    )
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/domain/a.ts": `import { Layer } from "effect/Layer"`,
      })[0] ?? "",
      /domain\/ is pure/,
    )
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/domain/a.ts": `import * as http from "effect/http"`,
      })[0] ?? "",
      /effect data modules/,
    )
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/domain/a.ts": `import { readFileSync } from "node:fs"`,
      })[0] ?? "",
      /effect data modules/,
    )
  })

  it("accepts a domain of data", () => {
    ok({
      ...Object.fromEntries([index("plugins")]),
      "plugins/domain/a.ts": `import { Option, Schema } from "effect"\nimport { x } from "./b.ts"`,
      "plugins/domain/b.ts": `export const x = 1`,
    })
  })

  it("a domain that imports its application or another context", () => {
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/domain/a.ts": `import { x } from "../application/b.ts"`,
        "plugins/application/b.ts": `export const x = 1`,
      })[0] ?? "",
      /domain\/ may not import application\//,
    )
    assert.match(
      check({
        ...Object.fromEntries([index("plugins"), index("platform")]),
        "plugins/domain/a.ts": `import { x } from "../../platform/index.ts"`,
      })[0] ?? "",
      /domain\/ imports no other context/,
    )
  })

  it("a port with an implementation", () => {
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/ports/A.ts": `export const layer = Layer.succeed(A, {})`,
      })[0] ?? "",
      /ports\/ holds types only/,
    )
  })

  it("an application that reaches an adapter, an rpc handler, or another context's internals", () => {
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/application/a.ts": `import { x } from "../adapters/b.ts"`,
        "plugins/adapters/b.ts": `export const x = 1`,
      })[0] ?? "",
      /application\/ may not import adapters\//,
    )
    assert.match(
      check({
        ...Object.fromEntries([index("plugins"), index("platform")]),
        "plugins/application/a.ts": `import { x } from "../../platform/application/b.ts"`,
        "platform/application/b.ts": `export const x = 1`,
      })[0] ?? "",
      /through platform\/index\.ts/,
    )
  })

  it("an rpc handler that reaches an adapter", () => {
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/rpc/handlers.ts": `import { x } from "../adapters/b.ts"`,
        "plugins/adapters/b.ts": `export const x = 1`,
      })[0] ?? "",
      /rpc\/ may not import adapters\//,
    )
  })

  it("a context that depends on one it may not, or in a loop", () => {
    assert.match(
      check({
        ...Object.fromEntries([index("platform"), index("plugins")]),
        "platform/Config.ts": `import { x } from "../plugins/index.ts"`,
      })[0] ?? "",
      /platform may not depend on plugins/,
    )
    const loop = check({
      "plugins/index.ts": `export {}`,
      "platform/index.ts": `import { x } from "../plugins/index.ts"`,
      "plugins/application/a.ts": `import { x } from "../../platform/index.ts"`,
    })
    assert.isTrue(
      loop.some((m) =>
        /in a loop: platform → plugins → platform|plugins → platform → plugins/.test(m),
      ),
    )
  })

  it("a context without an index.ts", () => {
    assert.match(
      check({ "plugins/domain/a.ts": `export const a = 1` })[0] ?? "",
      /has an index\.ts/,
    )
  })

  it("a context that imports app/ or a root", () => {
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/application/a.ts": `import { x } from "../../app/makeApp.ts"`,
      })[0] ?? "",
      /does not import app\//,
    )
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/application/a.ts": `import { x } from "../../main.ts"`,
      })[0] ?? "",
      /does not import a root/,
    )
  })

  it("accepts app/ and the roots reaching contexts by index.ts and adapters", () => {
    ok({
      ...Object.fromEntries([index("plugins")]),
      "plugins/adapters/b.ts": `export const x = 1`,
      "app/makeApp.ts": `import { a } from "../plugins/index.ts"\nimport { x } from "../plugins/adapters/b.ts"`,
      "main.ts": `import { a } from "./app/makeApp.ts"\nimport { x } from "./plugins/adapters/b.ts"`,
      "composition.ts": `export { x } from "./plugins/adapters/b.ts"`,
    })
  })

  it("app/ or a root reaching a context's application", () => {
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/application/b.ts": `export const x = 1`,
        "app/makeApp.ts": `import { x } from "../plugins/application/b.ts"`,
      })[0] ?? "",
      /app\/ reaches a context through its index\.ts/,
    )
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/application/b.ts": `export const x = 1`,
        "main.ts": `import { x } from "./plugins/application/b.ts"`,
      })[0] ?? "",
      /composition root reaches a context/,
    )
  })

  it("accepts the graph of CONTEXTS", () => {
    ok({
      ...Object.fromEntries([index("platform"), index("plugins")]),
      "plugins/application/a.ts": `import { a } from "../../platform/index.ts"\nimport { c } from "../domain/rules.ts"`,
      "plugins/domain/rules.ts": `import { Refused } from "@daive/sdk/contracts"\nexport const c = 1`,
      "plugins/rpc/handlers.ts": `import { a } from "../application/a.ts"`,
      "plugins/adapters/x.ts": `import { a } from "../ports/p.ts"`,
      "plugins/ports/p.ts": `import type { Effect } from "effect"\nimport type { P } from "../../../project/index.ts"\nexport interface Q { readonly a: Effect.Effect<P> }`,
    })
  })

  it("a file that leaves the server, but for the reader of a project, which a domain does not read", () => {
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/application/a.ts": `import { x } from "../../../web/catalogs.ts"`,
      })[0] ?? "",
      /leaves packages\/core\/src\/server/,
    )
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/application/a.ts": `import { x } from "../../../project/Project.ts"`,
      })[0] ?? "",
      /leaves packages\/core\/src\/server/,
    )
    assert.match(
      check({
        ...Object.fromEntries([index("plugins")]),
        "plugins/domain/a.ts": `import { x } from "../../../project/index.ts"`,
      })[0] ?? "",
      /domain\/ is pure: it reads no project/,
    )
  })
})
