/**
 * What a package of the workspace says of itself. Which packages will be published is said here,
 * by name: a package that loses `private` without being named would be published by mistake on
 * the first release.
 *
 * The published packages (`@daive/sdk`, `@daive/core`, `@daive/sandbox` and the repository's own
 * plugins, `@daive/plugin-agents`, `@daive/plugin-github`, `@daive/plugin-gitlab`,
 * `@daive/plugin-linear`, `@daive/plugin-loops`, `@daive/plugin-multiplex`, `@daive/plugin-notion`,
 * `@daive/plugin-schedules`, `@daive/plugin-scripts`, `@daive/plugin-vault`,
 * `@daive/plugin-vscode` and `@daive/plugin-workflows`) carry their
 * license, the Node they ask for and where their sources are (`repository`, with their folder),
 * publish as public, and have no `private` flag. Everything else (the root, the examples, every
 * plugin of an example) is private. In the repository every `exports` points at `src`, which Node
 * runs as it is; an installed package holds JavaScript, so `publishConfig` names `dist`, the
 * mirror of `src` that `scripts/build-packages.mjs` emits before a pack (`prepack`). The mirror is
 * mechanical: this rule computes it, and a manifest that says anything else fails. What a packed
 * archive really holds is `scripts/pack-check.mjs`'s to check.
 */

import type { Judged } from "./idle.ts"
import { MANIFEST_FILE, packageJsonOf, workspacePackageFolders } from "./layout.ts"
import { exists } from "./scan.ts"

/** The folders that will be published, and nothing else of the workspace will. */
export const PUBLISHED: ReadonlyArray<string> = [
  "packages/core",
  "packages/sandbox",
  "packages/sdk",
  "plugins/agents",
  "plugins/github",
  "plugins/gitlab",
  "plugins/linear",
  "plugins/loops",
  "plugins/mcp-tools",
  "plugins/multiplex",
  "plugins/notion",
  "plugins/pages",
  "plugins/schedules",
  "plugins/scripts",
  "plugins/skills",
  "plugins/stores",
  "plugins/templates",
  "plugins/vault",
  "plugins/vscode",
  "plugins/workflows",
]

/** The Node every published package asks for: the first that runs TypeScript sources as they are. */
export const NODE = ">=22.18"

/** The license every published package names. */
export const LICENSE = "MIT"

/** Where every published package says its sources are, with its own folder as `directory`. */
export const REPOSITORY = "git+https://github.com/daive-assistant/daive.git"

/** What a published package's `prepack` runs: its own build, from its own folder. */
export const PREPACK = "node ../../scripts/build-packages.mjs ."

/** The file that makes a package built into `dist` (`scripts/build-packages.mjs`). */
export const BUILD_CONFIG = "tsconfig.build.json"

/**
 * The folders of `src` a built package also publishes as its sources, by package, with why: what
 * the project's own build compiles rather than Node runs.
 */
export const PUBLISHED_SOURCES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "packages/core": {
    "src/web":
      "the web shell, which the project's Vite compiles with the project's plugins (virtual:daive/plugins)",
  },
}

/**
 * What a published plugin publishes beside its `dist`, by name, with why: the host and the app
 * read them by their names, from the plugin's folder. The manifest is required; the rest is
 * published when the plugin has it.
 */
export const PLUGIN_FILES: Readonly<Record<string, string>> = {
  [MANIFEST_FILE]: "the plugin's manifest, which the host reads to know what it is",
  docs: "the plugin's documentation, which the app reads by its name",
}

export interface Manifest {
  /** The package's folder, from the repository's root (`.` for the root). */
  readonly folder: string
  readonly json: Readonly<Record<string, unknown>>
  /** Whether it is built into `dist` (it has a `tsconfig.build.json`). */
  readonly built: boolean
  /** Whether it is a plugin (it has a `daive-plugin.json`). */
  readonly plugin: boolean
}

/** Every package of the workspace (`pnpm-workspace.yaml`), and its root, as it is on disk. */
export const workspaceManifests = (): ReadonlyArray<Manifest> =>
  [".", ...workspacePackageFolders()].flatMap((folder) => {
    const json = packageJsonOf(folder)
    const at = (file: string) => `${folder === "." ? "" : `${folder}/`}${file}`
    return json === undefined
      ? []
      : [{ folder, json, built: exists(at(BUILD_CONFIG)), plugin: exists(at(MANIFEST_FILE)) }]
  })

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const record = (value: unknown): Readonly<Record<string, unknown>> => (isRecord(value) ? value : {})

/** The files a map of `exports` (or `bin`) names, each with the key it is named under. */
export const targetsOf = (value: unknown): ReadonlyArray<readonly [string, string]> => {
  if (typeof value === "string") return [[".", value]]
  return Object.entries(record(value)).flatMap(([key, target]) =>
    typeof target === "string"
      ? [[key, target] as const]
      : targetsOf(target).map(([, file]) => [key, file] as const),
  )
}

/** The published form of a target of `src`, `null` for a target that is not in `src`. */
export const publishedOf = (target: string): string | null =>
  target.startsWith("./src/")
    ? `./dist/${target.slice("./src/".length)}`.replace(/\.tsx?$/, ".js")
    : null

/** The mirror of a map of targets, `null` when one of them cannot be mirrored. */
export const mirrorOf = (targets: unknown): Record<string, string> | null => {
  const mirror: Record<string, string> = {}
  for (const [key, target] of Object.entries(record(targets))) {
    const published = typeof target === "string" ? publishedOf(target) : null
    if (published === null) return null
    mirror[key] = published
  }
  return mirror
}

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other)

/**
 * What a published package's build says that it should not: it is built, its `files` are its
 * `dist`, the folders it publishes as sources (a `!` entry leaves something of them out) and, for
 * a plugin, what the host reads beside its code (`PLUGIN_FILES`), its `prepack` builds it, and
 * `publishConfig` names the mirror of `exports` and `bin`.
 */
const builtViolations = (
  { folder, json, built, plugin }: Manifest,
  sources: Readonly<Record<string, Readonly<Record<string, string>>>>,
): ReadonlyArray<string> => {
  if (!built) return [`is published, and is not built (${BUILD_CONFIG})`]
  const found: string[] = []
  const files = Array.isArray(json.files)
    ? json.files.filter((file): file is string => typeof file === "string")
    : []
  const own = Object.keys(sources[folder] ?? {})
  const beside = plugin ? Object.keys(PLUGIN_FILES) : []
  for (const needed of ["dist", ...own, ...(plugin ? [MANIFEST_FILE] : [])]) {
    if (!files.includes(needed)) found.push(`publishes its "${needed}" ("files")`)
  }
  for (const file of files) {
    if (file.startsWith("!")) {
      if (!own.some((source) => file.startsWith(`!${source}/`))) {
        found.push(`"files": ${file} leaves out nothing it publishes as sources`)
      }
    } else if (file !== "dist" && !own.includes(file) && !beside.includes(file)) {
      found.push(
        `"files": ${file} is neither "dist", nor sources it is said to publish, nor what a plugin is read by`,
      )
    }
  }
  if (record(json.scripts).prepack !== PREPACK) found.push(`builds before it is packed: ${PREPACK}`)
  const config = record(json.publishConfig)
  for (const key of ["exports", "bin"] as const) {
    if (json[key] === undefined) {
      if (config[key] !== undefined) found.push(`publishes a "${key}" it does not have`)
      continue
    }
    const mirror = mirrorOf(json[key])
    if (mirror === null) found.push(`has a "${key}" target outside ./src, which is not built`)
    else if (!same(config[key], mirror)) {
      found.push(`"publishConfig.${key}" is the mirror of "${key}": ${JSON.stringify(mirror)}`)
    }
  }
  return found
}

/** What the manifests say that they should not, one line each. */
export const manifestViolations = (
  manifests: ReadonlyArray<Manifest>,
  published: ReadonlyArray<string> = PUBLISHED,
  fileExists: (path: string) => boolean = exists,
  sources: Readonly<Record<string, Readonly<Record<string, string>>>> = PUBLISHED_SOURCES,
): ReadonlyArray<string> => {
  const found: string[] = []
  const names = new Map(
    manifests.map(({ folder, json }) => [String(json.name), { folder, json }] as const),
  )
  const versions = new Set<string>()

  for (const { folder, json, built, plugin } of manifests) {
    const fail = (message: string) => found.push(`${folder}: ${message}`)
    for (const key of ["exports", "bin"] as const) {
      for (const [entry, target] of targetsOf(json[key])) {
        const file = `${folder === "." ? "" : `${folder}/`}${target.replace(/^\.\//, "")}`
        if (!fileExists(file)) fail(`"${key}" names ${entry} → ${target}, which is not there`)
      }
    }
    const isPrivate = json.private === true
    if (!published.includes(folder)) {
      if (!isPrivate) fail("is not private, and is not named among the published packages")
      continue
    }
    if (isPrivate) {
      fail("is named among the published packages, and is private")
      continue
    }
    versions.add(String(json.version))
    if (record(json.engines).node !== NODE) fail(`asks for Node ${NODE} ("engines")`)
    if (json.license !== LICENSE) fail(`names its license, ${LICENSE}`)
    if (!same(json.repository, { type: "git", url: REPOSITORY, directory: folder })) {
      fail(`says where its sources are: ${REPOSITORY}, "directory" ${folder} ("repository")`)
    }
    if (record(json.publishConfig).access !== "public") {
      fail('publishes as public ("publishConfig.access")')
    }
    if (!fileExists(`${folder}/README.md`)) fail("has a README.md, which its page on npm shows")
    for (const problem of builtViolations({ folder, json, built, plugin }, sources)) fail(problem)

    for (const group of ["dependencies", "peerDependencies"] as const) {
      for (const [name, spec] of Object.entries(record(json[group]))) {
        if (typeof spec !== "string" || /^(?:link|file|portal):/.test(spec)) {
          fail(`${group}: ${name} is not something a registry gives (${String(spec)})`)
        }
        const other = names.get(name)
        if (other !== undefined && !published.includes(other.folder)) {
          fail(`${group}: ${name} is not published (${other.folder})`)
        }
        // A plugin runs in the app that loaded it: the `@daive/*` it is written with are the app's.
        if (plugin && group === "dependencies" && name.startsWith("@daive/")) {
          fail(`dependencies: ${name} is the app's, a peer of a plugin ("peerDependencies")`)
        }
      }
    }
  }
  if (versions.size > 1) {
    found.push(`the published packages share one version, not ${[...versions].sort().join(", ")}`)
  }
  return found
}

/**
 * The entries a published package must export, by its folder: what other packages and the
 * `daive` command reach it by. The command starts the sandbox's entry (`./main`) and builds a
 * sandbox's interface with its Devtools (`./web`); a plugin's tests take its harness
 * (`./testing`); a plugin's sandbox entry is written with the SDK's sandbox part (`./sandbox`),
 * and every side of a plugin with its handle (`./plugin`).
 */
export const REQUIRED_EXPORTS: Readonly<Record<string, ReadonlyArray<string>>> = {
  "packages/sandbox": ["./main", "./testing", "./web"],
  "packages/sdk": ["./contracts", "./i18n", "./plugin", "./server", "./web", "./sandbox"],
}

/** The required entries (`REQUIRED_EXPORTS`) a manifest does not export, one line each. */
export const missingExports = (
  manifests: ReadonlyArray<Manifest>,
  required: Readonly<Record<string, ReadonlyArray<string>>> = REQUIRED_EXPORTS,
): ReadonlyArray<string> =>
  Object.entries(required).flatMap(([folder, entries]) => {
    const manifest = manifests.find((one) => one.folder === folder)
    if (manifest === undefined) return [`${folder}: is not a package of the workspace`]
    const exported = new Set(targetsOf(manifest.json.exports).map(([key]) => key))
    return entries
      .filter((entry) => !exported.has(entry))
      .map((entry) => `${folder}: does not export ${entry}`)
  })

/**
 * What the rule judged (`idle.ts`): each folder named as published is a package of the workspace,
 * and each folder said published as sources is there.
 */
export const manifestsJudged = (
  manifests: ReadonlyArray<Manifest>,
  published: ReadonlyArray<string> = PUBLISHED,
  sources: Readonly<Record<string, Readonly<Record<string, string>>>> = PUBLISHED_SOURCES,
  fileExists: (path: string) => boolean = exists,
): ReadonlyArray<Judged> => [
  ...published.map((folder) => ({
    rule: `published packages: ${folder}`,
    count: manifests.some((manifest) => manifest.folder === folder) ? 1 : 0,
  })),
  ...Object.entries(sources).flatMap(([folder, folders]) =>
    Object.keys(folders).map((source) => ({
      rule: `published as sources: ${folder}/${source}`,
      count: fileExists(`${folder}/${source}`) ? 1 : 0,
    })),
  ),
]
