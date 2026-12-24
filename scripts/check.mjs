import { spawnSync } from "node:child_process"
import { appendFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import {
  branchPoint,
  changedSince,
  everything,
  jobsOf,
  PACKAGES,
  repository,
  stagesNamed,
  stagesOf,
} from "./stages.mjs"

/**
 * Lints, typechecks, tests and builds what a change touches (`stages.mjs` says what).
 *
 *   pnpm check                    what this branch changed since it left origin/main, not
 *                                 committed included
 *   pnpm check gitlab notion      these stages, and nothing else
 *   pnpm check --all              everything
 *   pnpm check --list             says what it would run, and runs nothing
 *
 * What the CI adds:
 *   --since <commit>              what changed since that commit
 *   --only <lint|types|tests|team|build>   one step, which may be repeated
 *   --shard <i>/<n>               a part of the tests
 *   --github                      writes the jobs to run in $GITHUB_OUTPUT, and runs nothing
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const STEPS = ["lint", "types", "tests", "team", "build"]

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    all: { type: "boolean", default: false },
    since: { type: "string" },
    only: { type: "string", multiple: true, default: STEPS },
    shard: { type: "string" },
    list: { type: "boolean", default: false },
    github: { type: "boolean", default: false },
  },
})
for (const step of values.only) {
  if (!STEPS.includes(step)) throw new Error(`--only ${step}: not one of ${STEPS.join(", ")}`)
}

const repo = repository()
const chosen = values.all
  ? everything(repo, "--all")
  : positionals.length > 0
    ? stagesNamed(positionals, repo)
    : stagesOf(changedSince(values.since ?? branchPoint()), repo)

const summary = [
  `Why: ${chosen.why}`,
  `Stages: ${chosen.stages.join(", ")}`,
  `Tests of other plugins: ${chosen.team.length === 0 ? "none" : chosen.team.join(", ")}`,
  `Examples built: ${chosen.build.length === 0 ? "none" : chosen.build.join(", ")}`,
  `pack-check: ${chosen.pack ? "yes" : "no"}`,
]
console.log(summary.join("\n"))

if (values.github) {
  const output = {
    jobs: JSON.stringify(jobsOf(chosen.stages)),
    team: chosen.team.length > 0,
    build: chosen.build.length > 0,
    pack: chosen.pack,
  }
  const lines = Object.entries(output).map(([key, value]) => `${key}=${value}\n`)
  appendFileSync(process.env.GITHUB_OUTPUT, lines.join(""))
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.map((line) => `- ${line}\n`).join(""))
}

/** What lies at the root and is no stage's, nor out of what Biome reads (`biome.json`). */
const repoPaths = () =>
  readdirSync(ROOT, { withFileTypes: true })
    .filter(
      ({ name }) => !["packages", "plugins", "examples", "website", "node_modules"].includes(name),
    )
    .filter((entry) => !entry.name.startsWith(".") || entry.name === ".github")
    .map((entry) => entry.name)

const foldersOf = (stage) => {
  if (stage === "repo") return repoPaths()
  if (stage === "examples") return ["examples"]
  return [PACKAGES.includes(stage) ? `packages/${stage}` : `plugins/${stage}`]
}

/** The filters of pnpm for the typecheck of a stage: the examples themselves are typed as built. */
const filterOf = (stage) =>
  stage === "examples" ? "./examples/*/plugins/*" : `./${foldersOf(stage)[0]}`

/**
 * The tests of a stage. Vitest keeps the files whose path holds one of these anywhere in it, even
 * given an absolute one: `test/` alone would be nearly all of them, so `repo` names each of its own.
 */
const testsOf = (stage) =>
  stage === "repo"
    ? ["test", "scripts"].flatMap((folder) =>
        readdirSync(`${ROOT}${folder}`, { recursive: true })
          .filter((path) => /\.test\.(?:ts|mjs)$/.test(path))
          .map((path) => `${folder}/${path}`),
      )
    : [`${foldersOf(stage)[0]}/`]

const onGitHub = process.env.GITHUB_ACTIONS === "true"
const vitest = (filters) => [
  "vitest",
  "run",
  ...filters,
  ...(values.shard === undefined ? [] : ["--shard", values.shard]),
]
const recursive = (filters, ...rest) => [...filters.flatMap((one) => ["--filter", one]), ...rest]

const workspaces = chosen.stages.filter((stage) => stage !== "repo")
const built = chosen.build.map((name) => `./examples/${name}`)

/** The commands of pnpm of each step. The tests all go in one run of Vitest, but in the CI. */
const COMMANDS = {
  lint: () => [
    [
      "biome",
      "check",
      ...(onGitHub ? ["--reporter=default", "--reporter=github"] : []),
      ...chosen.stages.flatMap(foldersOf),
    ],
  ],
  types: () => [
    ...(workspaces.length === 0 ? [] : [recursive(workspaces.map(filterOf), "run", "typecheck")]),
    ...(chosen.stages.includes("repo") ? [["tsc", "-p", "test"]] : []),
  ],
  tests: () => [
    vitest([
      ...chosen.stages.flatMap(testsOf),
      ...(values.only.includes("team") ? chosen.team : []),
    ]),
  ],
  team: () =>
    values.only.includes("tests") || chosen.team.length === 0
      ? []
      : [[...vitest(chosen.team), "--passWithNoTests"]],
  build: () =>
    built.length === 0
      ? []
      : [recursive(built, "run", "typecheck"), recursive(built, "exec", "daive", "build")],
}

if (!values.list && !values.github) {
  const failed = STEPS.filter((step) => values.only.includes(step)).filter((step) =>
    // Every step runs, and every command of it: all that is wrong is told at once.
    COMMANDS[step]()
      .map((command) => {
        console.log(`\n$ pnpm ${command.join(" ")}`)
        return spawnSync("pnpm", command, { cwd: ROOT, stdio: "inherit" }).status
      })
      .some((status) => status !== 0),
  )
  if (failed.length > 0) {
    console.error(`\nFailed: ${failed.join(", ")}`)
    process.exitCode = 1
  }
}
