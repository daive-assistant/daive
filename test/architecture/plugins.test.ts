import { assert, describe, it } from "@effect/vitest"
import { Effect, Result } from "effect"
// What the server itself reads a plugin's entries with: the test judges with the reader, not a copy.
import {
  exportedEntries,
  PLUGIN_ENTRY_NAMES,
} from "../../packages/core/src/project/PluginSource.ts"
import {
  decodeManifest,
  PLUGIN_ENTRIES,
  MANIFEST_FILE as SDK_MANIFEST_FILE,
} from "../../packages/sdk/src/contracts/index.ts"
import { idleRules } from "./idle.ts"
import {
  actionKindsOf,
  declaredOf,
  folderName,
  packageJsonOf,
  pluginFolders,
  pluginsWithManifest,
  rawManifestOf,
} from "./layout.ts"
import {
  MANIFEST_FILE,
  MESSAGES,
  PLUGIN_EXPORTS,
  pluginsJudged,
  sourceViolations,
} from "./plugins.rules.ts"
import { exists, findCycle, importsOf, readRepoFile, sourcesOf } from "./scan.ts"

/**
 * The packages a `package.json` lists for whoever installs it. A plugin another one needs is the
 * project's own copy: a peer of a published plugin (`manifests.rules.ts`).
 */
const listedOf = (json: ReturnType<typeof packageJsonOf>) =>
  Object.keys({
    ...((json?.dependencies ?? {}) as Record<string, string>),
    ...((json?.peerDependencies ?? {}) as Record<string, string>),
  })

describe("the plugins of this repository", () => {
  const folders = pluginsWithManifest()
  const ids = folders.map(folderName)
  const decoded = (folder: string) =>
    Effect.runSync(decodeManifest(readRepoFile(`${folder}/${MANIFEST_FILE}`)))

  it("are there, each folder with its manifest, under the name the SDK gives it", () => {
    assert.isAbove(folders.length, 0)
    assert.strictEqual(MANIFEST_FILE, SDK_MANIFEST_FILE)
    assert.deepStrictEqual(pluginFolders(), folders, "a plugin's folder holds a daive-plugin.json")
  })

  it("have sources, and the files judged where a plugin has one (idle.ts)", () => {
    const sources = sourcesOf(...folders.map((folder) => `${folder}/src`))
    assert.deepStrictEqual(
      idleRules([
        ...pluginsJudged(folders, sources),
        {
          rule: "a plugin's exports (<plugin>/package.json)",
          count: folders.filter((folder) => {
            const exported = packageJsonOf(folder)?.exports
            return typeof exported === "object" && exported !== null
          }).length,
        },
        // Each part is judged where a plugin has its file: a part no plugin keeps where the
        // convention says would leave "the same files as the convention" true of nothing.
        ...PLUGIN_ENTRY_NAMES.map((name) => ({
          rule: `a plugin's ${name} entry (<plugin>/${PLUGIN_ENTRIES[name]})`,
          count: folders.filter((folder) => exists(`${folder}/${PLUGIN_ENTRIES[name]}`)).length,
        })),
      ]),
      [],
    )
  })

  it.each(folders)("%s has a manifest that decodes, whose id is its folder's name", (folder) => {
    assert.strictEqual(decoded(folder).id, folderName(folder))
  })

  it.each(folders)("%s says its category, without leaving it to the fallback", (folder) => {
    assert.isDefined(decoded(folder).category, `${folder}: "category" in ${MANIFEST_FILE}`)
  })

  it.each(folders)(
    "%s gives the web its catalogs, the default export of its messages",
    (folder) => {
      // The core registers what `messages.ts` exports by default; without it, every sentence of
      // the plugin that a Text names shows as a key.
      const messages = `${folder}/${MESSAGES}`
      if (exists(messages)) {
        assert.match(
          readRepoFile(messages),
          /^export default \[\w+Messages/m,
          `${folder}: export default`,
        )
      }
    },
  )

  it.each(folders)("%s needs or uses plugins that exist, and not itself", (folder) => {
    const dependencies = declaredOf(rawManifestOf(folder))
    for (const needed of dependencies) assert.include(ids, needed, `${folder} needs ${needed}`)
    assert.notInclude(dependencies, folderName(folder))
  })

  it("do not need each other in a loop", () => {
    const graph = new Map(
      folders.map((folder) => [folderName(folder), new Set(declaredOf(rawManifestOf(folder)))]),
    )
    assert.isUndefined(findCycle(graph))
  })

  it.each(folders)(
    "%s has a package named after it, that lists the plugins it declares",
    (folder) => {
      const json = packageJsonOf(folder)
      assert.strictEqual(json?.name, `@daive/plugin-${folderName(folder)}`)
      const listed = listedOf(json)
      for (const needed of declaredOf(rawManifestOf(folder))) {
        assert.include(listed, `@daive/plugin-${needed}`, `${folder}: package.json lists ${needed}`)
      }
    },
  )

  it.each(folders)("%s exports its parts and its shared code, and nothing else", (folder) => {
    const exported = (packageJsonOf(folder)?.exports ?? {}) as Record<string, unknown>
    for (const subpath of Object.keys(exported)) {
      assert.include(PLUGIN_EXPORTS, subpath, `${folder}: "${subpath}" in its exports`)
    }
  })

  // The server finds a plugin's parts through its `exports` (`PluginSource`), and comes back to
  // the convention's paths without them: for the plugins of this repository both name the same.
  it.each(folders)(
    "%s names in its exports the parts the convention finds, and no other",
    (folder) => {
      const exported = exportedEntries(packageJsonOf(folder)?.exports)
      assert.isTrue(Result.isSuccess(exported), `${folder}: exports the server cannot read`)
      const named = Result.isSuccess(exported) ? { ...exported.success } : {}
      const conventional = Object.fromEntries(
        PLUGIN_ENTRY_NAMES.filter((name) => exists(`${folder}/${PLUGIN_ENTRIES[name]}`)).map(
          (name) => [name, `./${PLUGIN_ENTRIES[name]}`],
        ),
      )
      assert.deepStrictEqual(named, conventional, `${folder}: "exports" in package.json`)
    },
  )

  it.each(folders)(
    "%s imports the SDK and the plugins it declares, registers under its own name",
    (folder) => {
      const sources = sourcesOf(`${folder}/src`, `${folder}/test`)
      assert.deepStrictEqual(
        sourceViolations(
          folder,
          declaredOf(rawManifestOf(folder)),
          sources,
          actionKindsOf(rawManifestOf(folder)),
        ),
        [],
      )
    },
  )

  it.each(folders)("%s lists in its package.json each plugin it imports", (folder) => {
    const listed = listedOf(packageJsonOf(folder))
    for (const source of sourcesOf(`${folder}/src`)) {
      for (const ref of importsOf(source.text)) {
        const other = /^(@daive\/plugin-([a-z0-9-]+))/.exec(ref.specifier)
        if (other?.[2] !== undefined && other[2] !== folderName(folder)) {
          assert.include(listed, other[1] ?? "", `${source.path}:${ref.line}`)
        }
      }
    }
  })
})

describe("the plugin rules reject", () => {
  const FOLDER = "examples/demo/plugins/demo"
  const check = (
    text: string,
    dependencies: ReadonlyArray<string> = [],
    path = `${FOLDER}/src/server/a.ts`,
    actionKinds: ReadonlyArray<string> = [],
  ) => sourceViolations(FOLDER, dependencies, [{ path, text }], actionKinds)

  it("an import of the core, or of the sandbox outside a test", () => {
    assert.match(check(`import { x } from "@daive/core"`)[0] ?? "", /does not import the core/)
    assert.match(
      check(`import { x } from "@daive/core/composition"`)[0] ?? "",
      /does not import the core/,
    )
    assert.match(
      check(`import { TestApp } from "@daive/sandbox/testing"`)[0] ?? "",
      /take @daive\/sandbox\/testing, nothing else/,
    )
    assert.deepStrictEqual(
      check(`import { TestApp } from "@daive/sandbox/testing"`, [], `${FOLDER}/test/a.test.ts`),
      [],
    )
    assert.match(
      check(`import { x } from "@daive/sandbox/main"`, [], `${FOLDER}/test/a.test.ts`)[0] ?? "",
      /nothing else of the sandbox/,
    )
    assert.deepStrictEqual(check(`import { x } from "@daive/sdk/server"`), [])
  })

  it("an import of a plugin it does not declare", () => {
    assert.match(
      check(`import { x } from "@daive/plugin-other/server"`)[0] ?? "",
      /other is not in the dependencies of demo/,
    )
    assert.deepStrictEqual(check(`import { x } from "@daive/plugin-other/server"`, ["other"]), [])
    assert.deepStrictEqual(check(`import { x } from "@daive/plugin-demo/shared"`), [])
  })

  it("a relative import that leaves the plugin", () => {
    assert.match(check(`import { x } from "../../../other/src/a.ts"`)[0] ?? "", /leaves the plugin/)
    assert.match(
      check(`import { x } from "../../../../daive.config.ts"`)[0] ?? "",
      /leaves the plugin/,
    )
    assert.deepStrictEqual(check(`import { x } from "../shared/a.ts"`), [])
  })

  it("a catalog outside the plugin's namespace", () => {
    assert.match(
      check(
        `export const M = defineMessages("web.demo", {})`,
        [],
        `${FOLDER}/src/messages.ts`,
      )[0] ?? "",
      /named demo or demo\.<name>/,
    )
    assert.deepStrictEqual(check(`defineMessages("demo", {})\ndefineMessages("demo.web", {})`), [])
  })

  it("a plugin whose sources are gone, and a file no plugin keeps where it is judged", () => {
    const tree = [
      "plugins/demo/src/server/index.ts",
      "plugins/demo/src/messages.ts",
      "examples/x/plugins/other/src/web/index.tsx",
    ].map((path) => ({ path, text: "" }))
    const both = ["plugins/demo", "examples/x/plugins/other"]
    assert.deepStrictEqual(idleRules(pluginsJudged(both, tree)), [])
    assert.match(
      idleRules(pluginsJudged([...both, "plugins/gone"], tree))[0] ?? "",
      /^the sources of a plugin: plugins\/gone\/src: judged nothing/,
    )
    const [message, ...others] = idleRules(
      pluginsJudged(
        both,
        tree.map((one) => ({ ...one, path: one.path.replace("/src/server/", "/src/backend/") })),
      ),
    )
    assert.deepStrictEqual(others, [])
    assert.match(message ?? "", /^a plugin's src\/server\/index\.ts .*: judged nothing/)
    assert.match(idleRules(pluginsJudged([], tree))[0] ?? "", /^the plugins \(/)
  })

  it("a target kind outside the plugin's namespace", () => {
    assert.match(
      check(`export default { targetLooks: { "other.thing": { icon: 1 } } }`)[0] ?? "",
      /targetLooks: the kind other\.thing is not under demo/,
    )
    assert.match(
      check(`export default { targetLooks: { demo: {}, otherdemo: {} } }`)[0] ?? "",
      /targetLooks: the kind otherdemo/,
    )
    assert.deepStrictEqual(
      check(`export default { targetLooks: { "demo.thing": {}, demo: {} } }`),
      [],
    )
  })

  it("an action look of a kind the plugin's manifest does not declare", () => {
    assert.match(
      check(`export default { actionLooks: { agent: {} } }`)[0] ?? "",
      /actionLooks: the kind agent is not in the actionKinds of demo's manifest/,
    )
    // Under its namespace is no longer enough: an action kind is global, and declared.
    assert.match(
      check(`export default { actionLooks: { "demo.run": {} } }`, [], undefined, ["run"])[0] ?? "",
      /actionLooks: the kind demo\.run is not in the actionKinds/,
    )
    assert.match(
      check(`export default { actionLooks: { agent: {}, other: {} } }`, [], undefined, [
        "agent",
      ])[0] ?? "",
      /actionLooks: the kind other is not in the actionKinds/,
    )
  })

  it("passes an action look of a declared kind, whatever its name", () => {
    assert.deepStrictEqual(
      check(`export default { actionLooks: { agent: {} } }`, [], undefined, ["agent"]),
      [],
    )
    assert.deepStrictEqual(
      check(
        `export default { targetLooks: { "demo.thing": {} }, actionLooks: { agent: {}, run: {} } }`,
        [],
        undefined,
        ["agent", "run"],
      ),
      [],
    )
  })
})
