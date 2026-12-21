import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import { foldersIn, readRepoFile, sourcesOf } from "./scan.ts"
import {
  BUILDER_FILE,
  FACADE_FILE,
  FACADE_KEYS,
  facadeKeysOf,
  forbiddenNamesIn,
  OWN_SESSION_KEYS,
  spreadsOf,
} from "./sessions-facade.rules.ts"

/** The `src` folders of every plugin: the repository's and those of the examples' projects. */
const pluginSourceFolders = (): ReadonlyArray<string> => [
  ...foldersIn("plugins").map((name) => `plugins/${name}/src`),
  ...foldersIn("examples").flatMap((example) =>
    foldersIn(`examples/${example}/plugins`).map(
      (name) => `examples/${example}/plugins/${name}/src`,
    ),
  ),
]

describe("the sessions a plugin sees", () => {
  it("are the facade's four keys, and a session it holds its ten, no more", () => {
    const keys = facadeKeysOf(readRepoFile(FACADE_FILE))
    assert.deepStrictEqual(keys.sessions, [...FACADE_KEYS])
    assert.deepStrictEqual(keys.own, [...OWN_SESSION_KEYS])
  })

  it("are built key by key: the builder spreads none of the core's objects", () => {
    assert.deepStrictEqual(spreadsOf(readRepoFile(BUILDER_FILE)), [])
  })

  it("a plugin names none of the core's RPCs that are mine alone", () => {
    const sources = sourcesOf(...pluginSourceFolders())
    assert.deepStrictEqual(
      idleRules([{ rule: "the names a plugin's sources never name", count: sources.length }]),
      [],
    )
    const found = sources.flatMap((source) =>
      forbiddenNamesIn(source.text).map((where) => `${source.path}:${where}`),
    )
    assert.deepStrictEqual(found, [])
  })

  it("tells a facade with a key too many, a spread service and a forbidden name", () => {
    const wider = [
      "export class Sessions extends Context.Service<",
      "  Sessions,",
      "  {",
      "    readonly list: Effect.Effect<ReadonlyArray<SessionSummary>>",
      "    readonly answer: (id: string, request: string) => Effect.Effect<void>",
      "  }",
      '>()("@daive/sdk/server/Sessions") {}',
      "export interface OwnSession {",
      "  readonly id: string",
      "  readonly setOptions: (options: { readonly mode: string }) => Effect.Effect<void>",
      "}",
    ].join("\n")
    assert.deepStrictEqual(facadeKeysOf(wider), {
      sessions: ["list", "answer"],
      own: ["id", "setOptions"],
    })
    assert.deepStrictEqual(spreadsOf("const facade = { ...held, own }\nconst { a, ...spec } = b"), [
      "1: ...held",
    ])
    assert.deepStrictEqual(forbiddenNamesIn('client.AnswerPermission({})\nconst x = "AskFirst"'), [
      "1: AnswerPermission",
      "2: AskFirst",
    ])
    assert.deepStrictEqual(forbiddenNamesIn('client.mutation("AnswerLaunch")'), ["1: AnswerLaunch"])
  })
})
