import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { packageDependenciesOf, packageJsonOf } from "../test/architecture/layout.ts"
import { foldersIn } from "../test/architecture/scan.ts"
import {
  declaredBy,
  pluginTestPaths,
  pluginTests,
  realTree,
} from "../test/architecture/team-tests.rules.ts"

/**
 * What a change has to prove: the stages to run for the files it touches. It is the one rule, read
 * by `pnpm check` on this machine and by the CI (`.github/workflows/ci.yml`).
 *
 * A stage is one folder, linted, typechecked and tested: a package, a plugin, `examples` (with the
 * plugins they hold), or `repo`, what lies outside of them (`test/`, `scripts/`), which always runs
 * since the architecture tests read every source. Beside them:
 * - `team`: the tests that start a plugin of the change without their own plugin declaring it
 *   (`*.team.test.ts`), those of a stage that runs anyway left out;
 * - `build`: the examples built and typechecked, those that list a plugin of the change;
 * - `pack`: whether `scripts/pack-check.mjs` has something new to say. It is long, and `main`
 *   always runs it: a change of the plugins alone does not.
 *
 * A file this rule does not know runs everything.
 */

/** The packages, which every plugin needs: one that changes runs everything. */
export const PACKAGES = ["sdk", "core", "sandbox"]

/** How many jobs of the CI share the tests of a stage too long for one. */
const SHARDS = { core: 3 }

/** What changes no stage but `repo`. Anything else at the root runs everything. */
const REPO_ONLY = [
  /^(?:docs|scripts|test|website|\.claude|\.github|\.specs)\//,
  /^[^/]+\.md$/,
  /^LICENSE$/,
]

/** What the published archives are made of, or checked by, besides the packages. */
const PACKED = [
  /^scripts\//,
  /^plugins\/[^/]+\/(?:package|tsconfig[^/]*)\.json$/,
  /^website\/src\/content\/docs\/docs\/guides\/start\.mdx$/,
]

/**
 * What the rule reads of the repository:
 * - `plugins`: each plugin's name, with the plugins it `needs` (itself included);
 * - `examples`: each example's name, with the `plugins` it lists;
 * - `tests`: each test of a plugin (`path`, `plugin`), with the `others` it starts undeclared and
 *   the `examples` it runs.
 */
export const repository = () => {
  const tree = realTree()
  const nameOf = (folder) => folder.split("/")[1]
  const plugins = [...tree.plugins.values()].map((folder) => ({
    name: nameOf(folder),
    needs: [...declaredBy(folder, tree)].map(nameOf),
  }))
  const examples = foldersIn("examples")
    .filter((name) => packageJsonOf(`examples/${name}`) !== undefined)
    .map((name) => ({
      name,
      plugins: [...packageDependenciesOf(`examples/${name}`)].flatMap((one) => {
        const folder = tree.plugins.get(one)
        return folder === undefined ? [] : [nameOf(folder)]
      }),
    }))
  const tests = pluginTests(pluginTestPaths(), tree).map((test) => ({
    path: test.path,
    plugin: nameOf(test.plugin),
    others: test.others.map(nameOf),
    examples: [...test.projects].filter((one) => one.startsWith("examples/")).map(nameOf),
  }))
  return { plugins, examples, tests }
}

/** Everything, with why. */
export const everything = (repo, why) => ({
  why,
  all: true,
  stages: ["repo", ...PACKAGES, "examples", ...repo.plugins.map((one) => one.name)],
  team: [],
  build: repo.examples.map((one) => one.name),
  pack: true,
})

/** The stages of the change that touches `files` (paths from the root of the repository). */
export const stagesOf = (files, repo) => {
  const known = new Set(repo.plugins.map((one) => one.name))
  const plugins = new Set()
  const examples = new Set()
  for (const file of files) {
    const [top, name] = file.split("/")
    if (top === "plugins" && known.has(name)) plugins.add(name)
    else if (top === "examples" && repo.examples.some((one) => one.name === name))
      examples.add(name)
    else if (!REPO_ONLY.some((one) => one.test(file))) return everything(repo, `${file} changed`)
  }

  // An example runs in the tests of the plugins that name it: theirs, not another stage's.
  for (const test of repo.tests) {
    if (test.examples.some((one) => examples.has(one))) plugins.add(test.plugin)
  }
  const run = repo.plugins
    .filter((one) => one.needs.some((needed) => plugins.has(needed)))
    .map((one) => one.name)
  return {
    why: `${files.length} files changed`,
    all: false,
    stages: ["repo", ...(examples.size > 0 ? ["examples"] : []), ...run],
    team: repo.tests
      .filter((one) => !run.includes(one.plugin) && one.others.some((other) => run.includes(other)))
      .map((one) => one.path),
    build: repo.examples
      .filter((one) => examples.has(one.name) || one.plugins.some((name) => run.includes(name)))
      .map((one) => one.name),
    pack: files.some((file) => PACKED.some((one) => one.test(file))),
  }
}

/** The stages asked for by name, alone: what depends on them is not added. */
export const stagesNamed = (names, repo) => {
  const all = everything(repo, "named")
  const unknown = names.filter((name) => !all.stages.includes(name))
  if (unknown.length > 0) {
    throw new Error(`No stage ${unknown.join(", ")}. The stages: ${all.stages.join(", ")}`)
  }
  return { ...all, all: false, stages: names, build: [], pack: false }
}

/**
 * The jobs of the CI, one per stage; a long stage's tests are shared by several, the first of
 * which lints and typechecks.
 */
export const jobsOf = (stages) =>
  stages.flatMap((stage) => {
    const count = SHARDS[stage] ?? 1
    return Array.from({ length: count }, (_, index) => ({
      name: count === 1 ? stage : `${stage} ${index + 1}/${count}`,
      stage,
      shard: `${index + 1}/${count}`,
      checks: index === 0,
    }))
  })

const ROOT = fileURLToPath(new URL("..", import.meta.url))

const git = (...args) =>
  execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })

/** The paths of an output of git with `-z`. */
const paths = (output) => output.split("\0").filter((one) => one !== "")

/**
 * The files changed since `since` (what this checkout holds, not committed and new ones included).
 * A file that moved is both its places: the one it left changed too.
 */
export const changedSince = (since) => [
  ...new Set([
    ...paths(git("diff", "--name-only", "--no-renames", "-z", since)),
    ...paths(git("ls-files", "--others", "--exclude-standard", "-z", ":/")),
  ]),
]

/** Where this branch left `origin/main`. */
export const branchPoint = () => git("merge-base", "origin/main", "HEAD").trim()
