/**
 * What a package of the workspace says of itself. Which packages will be published is said here,
 * by name: a package that loses `private` without being named would be published by mistake on
 * the first release.
 *
 * Milestone 0 publishes nothing, but the published set is already known: `@daive/sdk`,
 * `@daive/core` and `@daive/sandbox`, which carry their license and the Node they ask for, and no
 * `private` flag. Everything else (the root, the examples, every plugin) is private. What an
 * installed package holds (its packed archive, `files`, a built form of its sources) is checked
 * when publication arrives, at milestone 2.
 */

import type { Judged } from "./idle.ts"
import { packageJsonOf, workspacePackageFolders } from "./layout.ts"
import { exists } from "./scan.ts"

/** The folders that will be published, and nothing else of the workspace will. */
export const PUBLISHED: ReadonlyArray<string> = [
  "packages/core",
  "packages/sandbox",
  "packages/sdk",
]

/** The Node every published package asks for: the first that runs TypeScript sources as they are. */
export const NODE = ">=22.18"

/** The license every published package names. */
export const LICENSE = "MIT"

export interface Manifest {
  /** The package's folder, from the repository's root (`.` for the root). */
  readonly folder: string
  readonly json: Readonly<Record<string, unknown>>
}

/** Every package of the workspace (`pnpm-workspace.yaml`), and its root, as it is on disk. */
export const workspaceManifests = (): ReadonlyArray<Manifest> =>
  [".", ...workspacePackageFolders()].flatMap((folder) => {
    const json = packageJsonOf(folder)
    return json === undefined ? [] : [{ folder, json }]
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

/** What the manifests say that they should not, one line each. */
export const manifestViolations = (
  manifests: ReadonlyArray<Manifest>,
  published: ReadonlyArray<string> = PUBLISHED,
  fileExists: (path: string) => boolean = exists,
): ReadonlyArray<string> => {
  const found: string[] = []
  const names = new Map(
    manifests.map(({ folder, json }) => [String(json.name), { folder, json }] as const),
  )
  const versions = new Set<string>()

  for (const { folder, json } of manifests) {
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

    for (const group of ["dependencies", "peerDependencies"] as const) {
      for (const [name, spec] of Object.entries(record(json[group]))) {
        if (typeof spec !== "string" || /^(?:link|file|portal):/.test(spec)) {
          fail(`${group}: ${name} is not something a registry gives (${String(spec)})`)
        }
        const other = names.get(name)
        if (other !== undefined && !published.includes(other.folder)) {
          fail(`${group}: ${name} is not published (${other.folder})`)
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
 * (`./testing`); a plugin's sandbox entry is written with the SDK's sandbox part (`./sandbox`).
 */
export const REQUIRED_EXPORTS: Readonly<Record<string, ReadonlyArray<string>>> = {
  "packages/sandbox": ["./main", "./testing", "./web"],
  "packages/sdk": ["./contracts", "./i18n", "./server", "./web", "./sandbox"],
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

/** What the rule judged (`idle.ts`): each folder named as published is a package of the workspace. */
export const manifestsJudged = (
  manifests: ReadonlyArray<Manifest>,
  published: ReadonlyArray<string> = PUBLISHED,
): ReadonlyArray<Judged> =>
  published.map((folder) => ({
    rule: `published packages: ${folder}`,
    count: manifests.some((manifest) => manifest.folder === folder) ? 1 : 0,
  }))
