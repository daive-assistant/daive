/**
 * What the tests of a plugin start of the other plugins. A test may run a project that lists
 * several plugins (`examples/team`, a project of its fixtures): one it starts that its own plugin
 * does not declare in its `package.json` can break it, and nothing else says so. Such a test is
 * named `*.team.test.ts`, so that a pull request that touches the other plugin alone runs it too
 * (`scripts/stages.mjs`, the stage Team). This rule asks for the name, both ways.
 *
 * What a test starts is read in its text and in what it imports of its plugin's `test/`: every
 * relative path that is the folder of a plugin, or a project, whose `daive.config.ts` lists its own.
 */

import type { Judged } from "./idle.ts"
import { packageDependenciesOf, packageJsonOf } from "./layout.ts"
import { exists, foldersIn, importsOf, readRepoFile, sourcesOf, stringLiteralsOf } from "./scan.ts"

/** What the rule reads of the repository. Its tests give a made-up one. */
export interface Tree {
  /** The plugins of `plugins/`, by the name of their package. */
  readonly plugins: ReadonlyMap<string, string>
  /** The names of the packages a folder's `package.json` lists. */
  readonly dependencies: (folder: string) => ReadonlySet<string>
  /** The text of a file, `undefined` when there is none. */
  readonly read: (path: string) => string | undefined
}

/** The repository as it is on disk. */
export const realTree = (): Tree => ({
  plugins: new Map(
    foldersIn("plugins").flatMap((name) => {
      const json = packageJsonOf(`plugins/${name}`)
      return typeof json?.name === "string" ? [[json.name, `plugins/${name}`] as const] : []
    }),
  ),
  dependencies: packageDependenciesOf,
  read: (path) => (exists(path) ? readRepoFile(path) : undefined),
})

/** The plugins (their folders) a plugin needs, itself included, as the `package.json` files say. */
export const declaredBy = (folder: string, tree: Tree): ReadonlySet<string> => {
  const found = new Set<string>()
  const add = (one: string) => {
    if (found.has(one)) return
    found.add(one)
    for (const name of tree.dependencies(one)) {
      const plugin = tree.plugins.get(name)
      if (plugin !== undefined) add(plugin)
    }
  }
  add(folder)
  return found
}

/** What a test starts: the projects it runs and the plugins, by their folders. */
export interface Started {
  readonly projects: ReadonlySet<string>
  readonly plugins: ReadonlySet<string>
}

const CONFIG = "daive.config.ts"

/** The path a relative specifier names from a folder, without a slash at its end. */
const from = (folder: string, specifier: string): string => {
  const parts = folder.split("/")
  for (const part of specifier.split("/")) {
    if (part === "..") parts.pop()
    else if (part !== "." && part !== "") parts.push(part)
  }
  return parts.join("/")
}

const folderOf = (path: string): string => path.split("/").slice(0, -1).join("/")

/** What the test at `path` starts, with what it imports of its plugin's `test/`. */
export const startedBy = (path: string, tree: Tree): Started => {
  const folders = new Set(tree.plugins.values())
  const projects = new Set<string>()
  const plugins = new Set<string>()
  const read = new Set<string>()

  const plugin = (folder: string, specifier: string) => {
    const named = specifier.startsWith(".") ? from(folder, specifier) : tree.plugins.get(specifier)
    if (named !== undefined && folders.has(named)) plugins.add(named)
  }

  const visit = (file: string) => {
    if (read.has(file)) return
    read.add(file)
    const text = tree.read(file)
    if (text === undefined) return
    const folder = folderOf(file)
    for (const { value } of stringLiteralsOf(text)) {
      if (!value.startsWith(".")) continue
      plugin(folder, value)
      const project = from(folder, value)
      const config = tree.read(`${project}/${CONFIG}`)
      if (config === undefined) continue
      projects.add(project)
      for (const listed of stringLiteralsOf(config)) plugin(project, listed.value)
    }
    for (const { specifier } of importsOf(text)) {
      if (!specifier.startsWith(".")) continue
      const imported = from(folder, specifier)
      if (/^plugins\/[^/]+\/test\//.test(imported)) visit(imported)
    }
  }
  visit(path)
  return { projects, plugins }
}

/** A test of a plugin, with what it starts. */
export interface PluginTest extends Started {
  readonly path: string
  /** The folder of the plugin it is a test of. */
  readonly plugin: string
  /** The plugins it starts that its own does not declare. */
  readonly others: ReadonlyArray<string>
}

export const TEAM_TEST = /\.team\.test\.tsx?$/

/** The tests of the plugins (`paths`: those of `plugins/<name>/`), each with what it starts. */
export const pluginTests = (paths: ReadonlyArray<string>, tree: Tree): ReadonlyArray<PluginTest> =>
  paths.flatMap((path) => {
    const plugin = /^plugins\/[^/]+(?=\/)/.exec(path)?.[0]
    if (plugin === undefined || !/\.test\.tsx?$/.test(path)) return []
    const started = startedBy(path, tree)
    const declared = declaredBy(plugin, tree)
    const others = [...started.plugins].filter((one) => !declared.has(one)).toSorted()
    return [{ path, plugin, ...started, others }]
  })

/** The paths of the plugins' tests in the repository. */
export const pluginTestPaths = (): ReadonlyArray<string> =>
  sourcesOf("plugins")
    .map((source) => source.path)
    .filter((path) => /\.test\.tsx?$/.test(path))

/** The tests whose name does not say what they start, a sentence each. */
export const teamTestViolations = (tests: ReadonlyArray<PluginTest>): ReadonlyArray<string> =>
  tests.flatMap(({ path, others }) => {
    if (others.length > 0 === TEAM_TEST.test(path)) return []
    return others.length > 0
      ? [
          `${path}: starts ${others.join(", ")}, which its plugin does not declare. Name it *.team.test.ts, or it does not run when they change`,
        ]
      : [`${path}: starts no plugin its own does not declare. Name it *.test.ts`]
  })

/** What the rule judged: the tests read, and those that start others. */
export const teamTestsJudged = (tests: ReadonlyArray<PluginTest>): ReadonlyArray<Judged> => [
  { rule: "team tests: tests of plugins/", count: tests.length },
  {
    rule: "team tests: start another plugin",
    count: tests.filter((t) => t.others.length > 0).length,
  },
]
