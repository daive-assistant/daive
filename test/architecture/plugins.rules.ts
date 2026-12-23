import { foldersJudged, type Judged } from "./idle.ts"
import { folderName, MANIFEST_FILE } from "./layout.ts"
import {
  callsOf,
  importsOf,
  objectKeysOf,
  packageOf,
  resolveRelative,
  type Source,
} from "./scan.ts"

export { MANIFEST_FILE }

/**
 * The files of a plugin that are judged where a plugin has one: a plugin need not have a server
 * side, nor sentences. What must be true is that some plugin has each (`pluginsJudged`): a file no
 * plugin keeps at that path any more is a rule over nothing.
 */
export const SERVER_ENTRY = "src/server/index.ts"
export const MESSAGES = "src/messages.ts"

/**
 * The subpaths a plugin's package may export: its parts (`PLUGIN_ENTRY_NAMES` of the core's
 * reader), `./shared`, what its sides and the plugins that declare it share, and `./keeper`,
 * the types of bridge it brings to the vault, which only the keeper reads, and `./sandbox`,
 * its sandbox entry, which only the sandbox reads.
 */
export const PLUGIN_EXPORTS = [
  "./server",
  "./web",
  "./messages",
  "./shared",
  "./keeper",
  "./sandbox",
]

/** Whether a name is the plugin's own: its id, or under it (`<id>.<name>`). */
export const inNamespace = (id: string, name: string): boolean =>
  name === id || name.startsWith(`${id}.`)

/**
 * What a plugin's sources break of the rules about what a plugin may import and register. A target
 * kind is named under the plugin's id; an action kind is one global name, so a look for one
 * (`actionLooks`) names a kind the plugin's manifest declares (`actionKinds`).
 */
export const sourceViolations = (
  folder: string,
  dependencies: ReadonlyArray<string>,
  sources: ReadonlyArray<Source>,
  actionKinds: ReadonlyArray<string> = [],
): ReadonlyArray<string> => {
  const id = folderName(folder)
  return sources.flatMap((source) => {
    const found: string[] = []
    const fail = (line: number, message: string) => found.push(`${source.path}:${line}: ${message}`)
    const isTest = /(?:\.test\.tsx?$|(?:^|\/)test\/)/.test(source.path)

    for (const ref of importsOf(source.text)) {
      const { specifier } = ref
      if (specifier.startsWith(".")) {
        if (ref.kind !== "glob" && packageOf(resolveRelative(source.path, specifier)) !== folder) {
          fail(ref.line, `${specifier} leaves the plugin`)
        }
        continue
      }
      // A plugin is written against the SDK and the plugins it declares, never against the core;
      // its tests run it in the sandbox's harness, and nothing else of the sandbox.
      if (/^@daive\/core(?:\/|$)/.test(specifier)) {
        fail(ref.line, `${specifier}: a plugin does not import the core`)
      }
      if (
        /^@daive\/sandbox(?:\/|$)/.test(specifier) &&
        !(isTest && specifier === "@daive/sandbox/testing")
      ) {
        fail(
          ref.line,
          `${specifier}: a plugin's tests take @daive/sandbox/testing, nothing else of the sandbox`,
        )
      }
      const other = /^@daive\/plugin-([a-z0-9-]+)/.exec(specifier)?.[1]
      if (other !== undefined && other !== id && !dependencies.includes(other)) {
        fail(ref.line, `${specifier}: ${other} is not in the dependencies of ${id}`)
      }
    }

    for (const call of callsOf(source.text, /\bdefineMessages\b/)) {
      const namespace = call.strings[0]
      if (namespace === undefined || !inNamespace(id, namespace)) {
        fail(
          call.line,
          `a message catalog is named ${id} or ${id}.<name>, not ${namespace ?? "a computed name"}`,
        )
      }
    }

    for (const keys of objectKeysOf(source.text, "targetLooks")) {
      for (const key of keys) {
        if (key !== undefined && !inNamespace(id, key)) {
          fail(1, `targetLooks: the kind ${key} is not under ${id}`)
        }
      }
    }
    for (const keys of objectKeysOf(source.text, "actionLooks")) {
      for (const key of keys) {
        if (key !== undefined && !actionKinds.includes(key)) {
          fail(1, `actionLooks: the kind ${key} is not in the actionKinds of ${id}'s manifest`)
        }
      }
    }
    return found
  })
}

/**
 * What the rules judged (`idle.ts`): plugins, the sources of each, and for each file judged where
 * a plugin has one, the plugins that have it.
 */
export const pluginsJudged = (
  folders: ReadonlyArray<string>,
  sources: ReadonlyArray<Source>,
): ReadonlyArray<Judged> => [
  {
    rule: `the plugins ({plugins/*,examples/*/plugins/*}/${MANIFEST_FILE})`,
    count: folders.length,
  },
  ...foldersJudged(
    "the sources of a plugin",
    folders.map((folder) => `${folder}/src`),
    sources,
  ),
  ...[SERVER_ENTRY, MESSAGES].map((file) => ({
    rule: `a plugin's ${file} (<plugin>/${file})`,
    count: folders.filter((folder) => sources.some((source) => source.path === `${folder}/${file}`))
      .length,
  })),
]
