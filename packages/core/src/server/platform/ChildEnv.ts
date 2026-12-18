import { existsSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { ChildEnv } from "@daive/sdk/server"
import { Layer } from "effect"
import {
  absolutePath,
  BASE_ALLOW,
  CLAUDE_CODE_FORCED,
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

/**
 * Makes `<home>/user-home` the home of this process itself (`HOME`, and `USERPROFILE` where the
 * system reads that): for the sandbox's server, so that a plugin that reads `~` (`os.homedir()`)
 * reads the sandbox's, never the person's. Called once the sandbox's home is checked against the
 * person's real one, before any plugin is loaded. Gives the new home.
 */
export const useIsolatedUserHome = (home: string): string => {
  const userHome = isolatedUserHome(home)
  mkdirSync(userHome, { recursive: true })
  process.env.HOME = userHome
  process.env.USERPROFILE = userHome
  return userHome
}

/** Where `name` is in an absolute folder of the server's own `PATH`, if anywhere. */
const found = (name: string): string | undefined =>
  absolutePath(process.env.PATH ?? "")
    .split(":")
    .map((folder) => join(folder, name))
    .find((file) => existsSync(file))

/** Where the link `link` leads, `null` when there is none. */
const linkOf = (link: string): string | null => {
  try {
    return readlinkSync(link)
  } catch {
    return null
  }
}

/**
 * `<home>/bin`: a link to the running node and to the person's git, and nothing else of theirs.
 * Made again at every start: a kept home whose node was upgraded away (a dangling link), or that
 * links another node than the server's, gets this one.
 */
const isolatedBin = (home: string): string => {
  const bin = join(home, "bin")
  mkdirSync(bin, { recursive: true })
  for (const name of ISOLATED_PROGRAMS) {
    const link = join(bin, name)
    const target = name === "node" ? process.execPath : found(name)
    if (target === undefined || linkOf(link) === target) continue
    rmSync(link, { force: true })
    try {
      symlinkSync(target, link)
    } catch (error) {
      // Another start on the same home made it meanwhile: fine when it is the same.
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || linkOf(link) !== target) {
        throw error
      }
    }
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
    return childEnvOf(base, { ...base, ...CLAUDE_CODE_FORCED }, ISOLATED_GIT_IDENTITY)
  })
