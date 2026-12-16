import { mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { ChildEnv } from "@daive/sdk/server"
import { Layer } from "effect"
import {
  BASE_ALLOW,
  claudeCodeEnvOf,
  type Environment,
  gitEnvOf,
  ISOLATED_GIT_IDENTITY,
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
 * Environments that know nothing of the person (sandbox, tests): `HOME` is `<home>/user-home`,
 * `PATH` a fixed list, git commits as the sandbox. Claude Code gets the same.
 */
export const ChildEnvIsolated = (home: string): Layer.Layer<ChildEnv> =>
  Layer.sync(ChildEnv, () => {
    const userHome = isolatedUserHome(home)
    mkdirSync(userHome, { recursive: true })
    const base: Record<string, string> = {
      PATH: isolatedPath(dirname(process.execPath)),
      HOME: userHome,
      LANG: "en_US.UTF-8",
      TZ: "UTC",
      ...ISOLATED_GIT_IDENTITY,
    }
    return childEnvOf(base, { ...base, CLAUDE_CODE_ENTRYPOINT: "sdk-ts" }, ISOLATED_GIT_IDENTITY)
  })
