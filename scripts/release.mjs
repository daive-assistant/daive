import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { environment, published } from "./pack-check.mjs"

/**
 * Publishes the packages on npm. A tag does it, in the CI (`.github/workflows/release.yml`); by
 * hand it is for what npm does not let the CI do, the first version of a new package. By hand:
 * every check of the repository, `pack-check` (which proves the archives install and run outside
 * the workspace), then those very archives, one after the other, each after the packages it
 * depends on.
 *
 *   pnpm release --dry-run    everything but the publication: says what would leave, and sends
 *                             nothing (npm is not called at all)
 *   pnpm release              asks npm who I am, then checks, then publishes
 *   pnpm release --registry http://127.0.0.1:4873
 *                             the same on a registry of this machine, to try it
 *   node scripts/release.mjs --proven <folder>
 *                             publishes the archives of that folder and checks nothing: for the
 *                             workflow, whose other jobs have proven the tag and these archives.
 *                             npm knows the workflow itself, at each publication (`npm trust`)
 *
 * The version is the manifests' (one for all, `manifests.rules.ts`). One with a prerelease is
 * published under the tag it names (`0.1.0-alpha.0`: `alpha`), any other under `latest`.
 *
 * What is published cannot be changed, so by hand nothing leaves from anything but `main` as it is
 * on GitHub. When a publication fails part way, the same command carries on: a package npm already
 * has at this version is left as it is.
 *
 * A test that fails only while the whole suite loads the machine does not stop it: the files that
 * failed run again by themselves (`testsAgain`), and those that then pass are named at the end, to
 * be repaired. One that keeps failing stops everything.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const NPM = "https://registry.npmjs.org/"

/** The most files that run again: more than that is something broken, not a loaded machine. */
const AGAIN_AT_MOST = 5
/** How many times they run again. */
const AGAIN = 2

/** The tag a version is published under: its prerelease's name, or `latest`. */
export const tagOf = (version) => {
  const prerelease = /^\d+\.\d+\.\d+-([^+]+)/.exec(version)?.[1]
  if (prerelease === undefined) return "latest"
  const name = /^([A-Za-z][A-Za-z-]*)(?:\.|$)/.exec(prerelease)?.[1]
  if (name === undefined || name === "latest") {
    throw new Error(`${version} names no tag: write its prerelease as "alpha.0"`)
  }
  return name
}

/**
 * The packages in the order they are published: each after those of the list it needs, so that
 * nobody can install one whose dependencies are not there yet.
 */
export const inOrder = (packages) => {
  const left = new Map(packages.map((one) => [one.json.name, one]))
  const ordered = []
  while (left.size > 0) {
    const ready = [...left.values()].filter(({ json }) =>
      Object.keys({ ...json.dependencies, ...json.peerDependencies }).every(
        (name) => name === json.name || !left.has(name),
      ),
    )
    if (ready.length === 0) throw new Error(`${[...left.keys()].join(", ")} need each other`)
    for (const one of ready) {
      ordered.push(one)
      left.delete(one.json.name)
    }
  }
  return ordered
}

/** The registry `--registry` names: npm's without it, or one of this machine. */
const registryOf = (named) => {
  if (named === undefined) return NPM
  const url = URL.parse(named)
  if (url?.protocol !== "http:" || url.hostname !== "127.0.0.1") {
    throw new Error("--registry takes a registry of this machine, http://127.0.0.1:<port>")
  }
  return url.href
}

/**
 * The test files that failed, from the repository's root, as Vitest's JSON report says them. None
 * for a run that failed otherwise (no report, an error outside of any test).
 */
export const failedFilesOf = (report, root) =>
  (report?.testResults ?? [])
    .filter(({ status }) => status === "failed")
    .map(({ name }) => relative(root, name))
    .toSorted()

/**
 * The tests: `run(files)` runs them (all of them for none) and gives whether they passed, with the
 * files that failed. The few that failed run again by themselves, `AGAIN` times at most. Gives the
 * files that failed, then passed; throws when some keep failing.
 */
export const testsAgain = (run, say = console.log) => {
  let last = run([])
  const first = last.failed
  for (let again = 0; !last.passed && again < AGAIN; again++) {
    const { failed } = last
    if (failed.length === 0 || failed.length > AGAIN_AT_MOST) break
    say(
      `\nThese failed, and run again by themselves:\n${failed.map((one) => `  ${one}`).join("\n")}`,
    )
    last = run(failed)
  }
  if (!last.passed) throw new Error("the tests failed")
  return first
}

/** Runs a command I see, in the repository: whether it succeeded. */
const shown = (command, args) => {
  console.log(`\n$ ${command} ${args.join(" ")}`)
  return spawnSync(command, args, { cwd: ROOT, stdio: "inherit", env: environment() }).status === 0
}

/** The same, and stops everything when it fails. */
const show = (command, args) => {
  if (!shown(command, args)) throw new Error(`${command} ${args.join(" ")} failed`)
}

/** Runs the test `files` (all of them for none), its report written in `folder`. */
const runTests = (folder) => (files) => {
  const file = join(folder, "tests.json")
  rmSync(file, { force: true })
  const passed = shown("pnpm", [
    "run",
    "test",
    ...files,
    "--reporter=default",
    "--reporter=json",
    `--outputFile.json=${file}`,
  ])
  if (passed) return { passed, failed: [] }
  try {
    return { passed, failed: failedFilesOf(JSON.parse(readFileSync(file, "utf8")), ROOT) }
  } catch {
    return { passed, failed: [] }
  }
}

const ask = (command, args, cwd = ROOT) => {
  const done = spawnSync(command, args, { cwd, encoding: "utf8", env: environment() })
  return { ok: done.status === 0, out: (done.stdout ?? "").trim(), err: (done.stderr ?? "").trim() }
}

/** Why what is here is not `main` as it is on GitHub; nothing when it is. */
const notMain = () => {
  const fetched = ask("git", ["fetch", "--quiet", "origin", "main"])
  if (!fetched.ok) return `origin/main could not be read: ${fetched.err}`
  if (ask("git", ["status", "--porcelain"]).out !== "") return "files are changed or not committed"
  const here = ask("git", ["rev-parse", "HEAD"]).out
  const there = ask("git", ["rev-parse", "origin/main"]).out
  return here === there
    ? null
    : `this is not origin/main (${here.slice(0, 7)}, ${there.slice(0, 7)})`
}

/** What the command's options say; an unknown one, or one without its value, is refused. */
export const optionsOf = (options) => {
  const { values } = parseArgs({
    args: options,
    options: {
      "dry-run": { type: "boolean", default: false },
      registry: { type: "string" },
      proven: { type: "string" },
    },
  })
  return {
    dry: values["dry-run"],
    registry: registryOf(values.registry),
    proven: values.proven === undefined ? null : resolve(values.proven),
  }
}

/**
 * Every check of the repository, then the archives, proven and left in `archives`. Gives the test
 * files that failed, then passed.
 */
const prove = (archives) => {
  const reports = mkdtempSync(join(tmpdir(), "daive-release-tests-"))
  try {
    for (const check of ["typecheck", "lint"]) show("pnpm", ["run", check])
    const unsteady = testsAgain(runTests(reports))
    show("pnpm", ["run", "build"])
    show("node", ["scripts/pack-check.mjs", "--archives", archives])
    return unsteady
  } finally {
    rmSync(reports, { recursive: true, force: true })
  }
}

const main = async () => {
  const { dry, registry, proven } = optionsOf(process.argv.slice(2))

  const packages = inOrder(published())
  const [version, ...others] = new Set(packages.map(({ json }) => json.version))
  if (version === undefined || others.length > 0) throw new Error("the packages share one version")
  const tag = tagOf(version)
  console.log(`${version}, under the tag "${tag}", on ${registry}:`)
  for (const { json } of packages) console.log(`  ${json.name}`)

  // `@daive:registry` too: a registry of my npm configuration for the scope would win otherwise.
  const to = [`--registry=${registry}`, `--@daive:registry=${registry}`]
  const archives = proven ?? mkdtempSync(join(tmpdir(), "daive-release-"))
  // npm runs where no project's configuration is.
  const npm = (...args) => ask("npm", [...args, ...to], archives)
  try {
    if (proven === null) {
      const refused = notMain()
      if (refused !== null) {
        if (!dry) throw new Error(`Only main, as it is on GitHub, is published: ${refused}`)
        console.log(`\nIt would be refused now: ${refused}`)
      }
      if (!dry) {
        const me = npm("whoami")
        if (!me.ok) throw new Error(`npm does not know me on ${registry}: run npm login first`)
        console.log(`\nPublished as ${me.out}`)
      }
    }
    const unsteady = proven === null ? prove(archives) : []
    const sayUnsteady = () => {
      if (unsteady.length === 0) return
      console.log("\nThese tests failed, then passed by themselves: to be repaired.")
      for (const file of unsteady) console.log(`  ${file}`)
    }

    const files = readdirSync(archives)
    const left = packages.map(({ json }) => {
      const file = `${json.name.replace("@", "").replace("/", "-")}-${version}.tgz`
      if (!files.includes(file)) throw new Error(`there is no archive ${file}`)
      return { name: json.name, args: ["publish", `./${file}`, "--tag", tag, "--access", "public"] }
    })

    if (dry) {
      console.log("\nNothing was sent. What would be, from the archives that were just proven:")
      for (const { args } of left) console.log(`  npm ${args.join(" ")}`)
      sayUnsteady()
      return
    }
    for (const { name, args } of left) {
      const there = npm("view", `${name}@${version}`, "version")
      if (there.ok && there.out === version) {
        console.log(`\n${name}@${version} is already there`)
        continue
      }
      if (!there.ok && !/E404/.test(there.err)) {
        throw new Error(`npm could not say whether ${name}@${version} is there:\n${there.err}`)
      }
      console.log(`\n$ npm ${args.join(" ")}`)
      const done = spawnSync("npm", [...args, ...to], {
        cwd: archives,
        stdio: "inherit",
        env: environment(),
      })
      if (done.status !== 0) {
        throw new Error(`${name} was not published. Run the same command again to carry on.`)
      }
    }
    console.log(`\n${version} is published. Where each tag points:`)
    for (const { name } of left) {
      console.log(`  ${name}  ${npm("dist-tag", "ls", name).out.replaceAll("\n", ", ")}`)
    }
    sayUnsteady()
  } finally {
    if (proven === null) rmSync(archives, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`\nfailed  ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
