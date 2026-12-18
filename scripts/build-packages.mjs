import { spawn } from "node:child_process"
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { availableParallelism } from "node:os"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

/**
 * Builds the libraries into their `dist/`, the form they are published in: Node refuses to strip
 * types under `node_modules`, so an installed package must hold JavaScript and declarations.
 * Inside the repository nothing reads `dist/`: every `exports` points at `src`.
 *
 *   node scripts/build-packages.mjs            every workspace package with a `tsconfig.build.json`
 *   node scripts/build-packages.mjs <folder>…  those ones (what a package's `prepack` calls)
 *
 * A package joins by having a `tsconfig.build.json` beside its `tsconfig.json`. For each one:
 * `dist/` is deleted, tsc emits `src/` into it, then every file of `src/` that tsc does not
 * compile (a stylesheet, a script run as is) is copied beside what was emitted. A part that needs
 * other compiler options (the browser's libraries for a web side) has a build config of its own
 * beside the first, `tsconfig.build.<part>.json`, emitted into the same `dist/` after it. A folder
 * of `src/` that holds TypeScript none of them emitted is left out (it is published as its
 * sources, or not at all). A diagnostic leaves the package without a `dist/` and makes this exit
 * with 1.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const BUILD_CONFIG = "tsconfig.build.json"
/** The build configs of a part of a package, emitted after `BUILD_CONFIG`, by name. */
const PART_CONFIG = /^tsconfig\.build\.[a-z0-9-]+\.json$/

/** The workspace's own tsc, run by this Node: no `PATH`, no `pnpm exec`. */
const TSC = (() => {
  const manifest = createRequire(join(ROOT, "package.json")).resolve("typescript/package.json")
  return join(dirname(manifest), JSON.parse(readFileSync(manifest, "utf8")).bin.tsc)
})()

/**
 * The folders of the workspace: the `packages:` list of `pnpm-workspace.yaml`, each entry a path
 * whose segments are folder names or a star, any folder (`examples/<any>/plugins/<any>`), and an
 * entry that starts with `!` leaves what it names out. Read by hand, as this script has Node
 * only; an entry of another shape (`**`, a partial `a*`) stops the build instead of being skipped
 * in silence.
 */
export const workspaceFolders = (root = ROOT) => {
  const lines = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8").split("\n")
  const start = lines.findIndex((line) => /^packages:\s*(#.*)?$/.test(line))
  if (start === -1) throw new Error("pnpm-workspace.yaml has no `packages:` list")
  const kept = new Set()
  const left = new Set()
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue
    const entry = /^\s+-\s+["']?([^"'#\s]+)["']?\s*(#.*)?$/.exec(line)?.[1]
    if (entry === undefined) break
    const leaves = entry.startsWith("!")
    const segments = entry
      .slice(leaves ? 1 : 0)
      .replace(/^\.\//, "")
      .replace(/\/$/, "")
      .split("/")
    if (segments.some((segment) => segment !== "*" && segment.includes("*"))) {
      throw new Error(`pnpm-workspace.yaml: I cannot read the packages entry "${entry}"`)
    }
    let found = [root]
    for (const segment of segments) {
      found = found.flatMap((parent) => {
        if (segment !== "*") return [join(parent, segment)]
        if (!existsSync(parent)) return []
        return readdirSync(parent, { withFileTypes: true })
          .filter((child) => child.isDirectory() && child.name !== "node_modules")
          .map((child) => join(parent, child.name))
      })
    }
    for (const folder of found) {
      if (existsSync(join(folder, "package.json"))) (leaves ? left : kept).add(folder)
    }
  }
  return [...kept].filter((folder) => !left.has(folder)).sort()
}

/** The build configs of the package in `folder`, in the order they are emitted. */
const buildConfigsOf = (folder) => [
  join(folder, BUILD_CONFIG),
  ...readdirSync(folder)
    .filter((name) => PART_CONFIG.test(name))
    .sort()
    .map((name) => join(folder, name)),
]

/** What tsc compiles: its output is already in `dist/`. A declaration file is not: it is copied. */
const isCompiled = (name) => /\.[cm]?tsx?$/.test(name) && !/\.d\.[cm]?ts$/.test(name)

/**
 * What is never published: the tests and what only they read. A module named `test<Name>`
 * (`testCatalogs.ts`, `testRender.tsx`) is one by its name; `TestPanel.tsx` is a component.
 */
const isTestOnly = (name, isDirectory) =>
  isDirectory
    ? name === "fixtures" || name === "__snapshots__"
    : /\.test\.[^.]+$/.test(name) || /^test[A-Z][^.]*\./.test(name)

/**
 * The test-only modules tsc emitted all the same: `tsconfig.build.base.json` names each one in its
 * `exclude`, and a new one that is not there yet would be published.
 */
const emittedTestOnly = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => isTestOnly(entry.name, entry.isDirectory()))
    .map((entry) => join(entry.parentPath, entry.name))

/** A compiler's config: never published, and it names files of the checkout. */
const isConfig = (name) => /^tsconfig(\..+)?\.json$/.test(name)

/** Whether `folder` holds, at any depth, a file tsc would compile. */
const holdsTypeScript = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true }).some(
    (entry) => entry.isFile() && isCompiled(entry.name),
  )

/**
 * Copies into `to` every file of `from` that tsc left behind; says how many. A folder that holds
 * TypeScript tsc emitted nothing of was left out of the build (the core's web shell): nothing of
 * it is copied either. A `node_modules` left in the sources by a tool (vitest's cache) is not the
 * package's: git ignores it, and it would be published in silence.
 */
export const copyOthers = (from, to) => {
  let copied = 0
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.name === "node_modules" || isTestOnly(entry.name, entry.isDirectory())) continue
    const source = join(from, entry.name)
    const target = join(to, entry.name)
    if (entry.isDirectory()) {
      if (!existsSync(target) && holdsTypeScript(source)) continue
      copied += copyOthers(source, target)
    } else if (entry.isFile() && !isCompiled(entry.name) && !isConfig(entry.name)) {
      cpSync(source, target, { recursive: true })
      copied += 1
    }
  }
  return copied
}

const countFiles = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .length

/** tsc on one build config, from the checkout's root so that diagnostics name full paths. */
const emit = (config) =>
  new Promise((done) => {
    const child = spawn(process.execPath, [TSC, "--project", config, "--pretty", "false"], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let output = ""
    child.stdout.on("data", (chunk) => {
      output += chunk
    })
    child.stderr.on("data", (chunk) => {
      output += chunk
    })
    child.on("error", (error) => done({ code: 1, output: String(error) }))
    child.on("close", (code) => done({ code: code ?? 1, output: output.trim() }))
  })

/** Builds one package; `diagnostics` is empty when its `dist/` is there and whole. */
const build = async (folder) => {
  const started = Date.now()
  const name = relative(ROOT, folder).split(sep).join("/") || "."
  const dist = join(folder, "dist")
  const refused = (diagnostics) => ({ name, diagnostics, line: `failed  ${name}` })
  const failed = (diagnostics) => {
    // Half a `dist/` would be packed as if it were whole.
    rmSync(dist, { recursive: true, force: true })
    return refused(diagnostics)
  }
  // Its `dist/`, if it has one, is not this script's: left alone.
  if (!existsSync(join(folder, BUILD_CONFIG))) return refused(`${name} has no ${BUILD_CONFIG}`)
  rmSync(dist, { recursive: true, force: true })
  for (const config of buildConfigsOf(folder)) {
    const { code, output } = await emit(config)
    if (code !== 0 || output !== "") {
      return failed(output || `tsc exited with ${code} on ${relative(ROOT, config)}`)
    }
  }
  if (!existsSync(dist)) return failed("tsc emitted nothing")
  const testOnly = emittedTestOnly(dist)
  if (testOnly.length > 0) {
    return failed(
      `Test-only modules were emitted; add them to the exclude of tsconfig.build.base.json:\n${testOnly
        .map((file) => `  ${relative(ROOT, file)}`)
        .join("\n")}`,
    )
  }
  try {
    const copied = copyOthers(join(folder, "src"), dist)
    const seconds = ((Date.now() - started) / 1000).toFixed(1)
    return {
      name,
      diagnostics: "",
      line: `built   ${name}  ${countFiles(dist)} files, ${copied} copied, ${seconds} s`,
    }
  } catch (error) {
    return failed(String(error))
  }
}

const main = async () => {
  const options = process.argv.slice(2)
  const folders =
    options.length > 0
      ? options.map((option) => resolve(option))
      : workspaceFolders().filter((folder) => existsSync(join(folder, BUILD_CONFIG)))
  for (const folder of folders) {
    if (!existsSync(folder) || !statSync(folder).isDirectory()) {
      throw new Error(`${folder} is not a folder`)
    }
  }
  if (folders.length === 0) throw new Error(`No workspace package has a ${BUILD_CONFIG}`)

  // tsc already uses several cores: a few at a time, and each result printed in the list's order.
  const jobs = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))
  const results = new Array(folders.length)
  let next = 0
  let printed = 0
  const worker = async () => {
    while (next < folders.length) {
      const index = next++
      results[index] = await build(folders[index])
      while (printed < folders.length && results[printed] !== undefined) {
        const { line, diagnostics } = results[printed++]
        console.log(diagnostics === "" ? line : `${line}\n${diagnostics}`)
      }
    }
  }
  await Promise.all(Array.from({ length: jobs }, worker))

  const failures = results.filter((result) => result.diagnostics !== "")
  if (failures.length > 0) {
    console.error(
      `${failures.length} of ${results.length} failed: ${failures.map(({ name }) => name).join(", ")}`,
    )
    process.exitCode = 1
  } else if (results.length > 1) {
    console.log(`${results.length} of ${results.length} built`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
