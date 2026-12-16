import { existsSync, mkdirSync, symlinkSync } from "node:fs"
import { delimiter, join } from "node:path"
import { ChildEnv } from "@daive/sdk/server"
import { Layer } from "effect"
import {
  BASE_ALLOW,
  claudeCodeEnvOf,
  type Environment,
  FORBIDDEN_PROGRAMS,
  gitEnvOf,
  ISOLATED_GIT_IDENTITY,
  ISOLATED_PROGRAMS,
  isolatedPath,
  pick,
} from "./childEnvAllowList.ts"

/** The service of a `base` environment: what each kind of child gets on top of it. */
const childEnvOf = (
  base: Readonly<Record<string, string>>,
  forClaudeCode: Readonly<Record<string, string>>,
  gitExtra: Readonly<Record<string, string>> = {},
) =>
  ChildEnv.of({
    base,
    forClaudeCode,
    forGit: gitEnvOf(base, gitExtra),
    forScript: (extra) => ({ ...base, ...extra }),
  })

/**
 * The real environments, from the server's, read once: every child gets only what its allow-list
 * names. The one place that reads `process.env` besides `Config.ts`.
 */
export const ChildEnvFromProcess: Layer.Layer<ChildEnv> = Layer.sync(ChildEnv, () => {
  const env: Environment = { ...process.env }
  return childEnvOf(pick(env, BASE_ALLOW), claudeCodeEnvOf(env))
})

/** The `HOME` of every child of the sandbox and the tests, under their own `home`. */
export const isolatedUserHome = (home: string): string => join(home, "user-home")

/** Where `name` is on the server's own `PATH`, if anywhere. */
const found = (name: string): string | undefined =>
  (process.env.PATH ?? "")
    .split(delimiter)
    .filter((folder) => folder !== "")
    .map((folder) => join(folder, name))
    .find((file) => existsSync(file))

/**
 * `<home>/bin`: a link to the running node and to the person's git, and nothing else of theirs.
 * Made once per home.
 */
const isolatedBin = (home: string): string => {
  const bin = join(home, "bin")
  mkdirSync(bin, { recursive: true })
  for (const name of ISOLATED_PROGRAMS) {
    const link = join(bin, name)
    const target = name === "node" ? process.execPath : found(name)
    if (target !== undefined && !existsSync(link)) symlinkSync(target, link)
  }
  return bin
}

/**
 * Refuses an isolated `PATH` that reaches the real Claude Code: a sandbox or a test that ran it
 * would spend the person's account on their machine.
 */
const refuseRealClaudeCode = (path: string): void => {
  for (const folder of path.split(":")) {
    for (const name of FORBIDDEN_PROGRAMS) {
      if (existsSync(join(folder, name))) {
        throw new Error(`An isolated PATH reaches ${join(folder, name)}: refused.`)
      }
    }
  }
}

/**
 * Environments that know nothing of the person (sandbox, tests): `HOME` is `<home>/user-home`,
 * `PATH` the home's own `bin` (node, git) and the system's folders, never a real `claude`, git
 * commits as the sandbox. Claude Code gets the same.
 */
export const ChildEnvIsolated = (home: string): Layer.Layer<ChildEnv> =>
  Layer.sync(ChildEnv, () => {
    const userHome = isolatedUserHome(home)
    mkdirSync(userHome, { recursive: true })
    const path = isolatedPath(isolatedBin(home))
    refuseRealClaudeCode(path)
    const base: Record<string, string> = {
      PATH: path,
      HOME: userHome,
      LANG: "en_US.UTF-8",
      TZ: "UTC",
      ...ISOLATED_GIT_IDENTITY,
    }
    return childEnvOf(base, { ...base, CLAUDE_CODE_ENTRYPOINT: "sdk-ts" }, ISOLATED_GIT_IDENTITY)
  })
