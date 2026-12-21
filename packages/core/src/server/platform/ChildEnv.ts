import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { isAbsolute, join } from "node:path"
import { fileURLToPath } from "node:url"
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
 * A fake program of the sandbox or a test (`SandboxPlugin.clis`, `TestAppOptions.clis`): put in
 * `<home>/bin` under `name`, it runs `program` (an absolute path or a `file:` URL) with the running
 * node, so that a child started through `ChildEnv` finds it by name on its isolated `PATH`.
 */
export interface IsolatedCli {
  readonly name: string
  readonly program: string
}

/** What starts every fake program `<home>/bin` holds: how a start knows one it made before. */
const CLI_MARK = "# A fake program of Daive's sandbox: made again at every start."

/** A name a fake program may take: a plain file name, never one of the isolated or forbidden. */
const CLI_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** `text` quoted for `sh`, whatever it holds. */
const shQuoted = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`

/** The file of `program`, absolute: refused when it is neither an absolute path nor a `file:` URL. */
const programFile = (cli: IsolatedCli): string => {
  const file = cli.program.startsWith("file:") ? fileURLToPath(cli.program) : cli.program
  if (!isAbsolute(file)) {
    throw new Error(
      `The fake program ${cli.name} names ${cli.program}: give an absolute path or a file: URL.`,
    )
  }
  if (!existsSync(file)) {
    throw new Error(`The fake program ${cli.name} names ${file}, which does not exist.`)
  }
  return file
}

/** The fake programs `clis`, checked: each a name of its own, none of node, git or claude. */
const checkedClis = (clis: ReadonlyArray<IsolatedCli>): ReadonlyArray<IsolatedCli> => {
  const reserved = new Set<string>([...ISOLATED_PROGRAMS, ...FORBIDDEN_PROGRAMS])
  const seen = new Set<string>()
  for (const cli of clis) {
    if (!CLI_NAME.test(cli.name) || reserved.has(cli.name)) {
      throw new Error(`A fake program cannot be named ${JSON.stringify(cli.name)}.`)
    }
    if (seen.has(cli.name)) {
      throw new Error(`Two fake programs are named ${cli.name}.`)
    }
    seen.add(cli.name)
  }
  return clis
}

/** Whether `file` is a fake program a start made (its mark), not anything else. */
const isFakeProgram = (file: string): boolean => {
  try {
    return lstatSync(file).isFile() && readFileSync(file, "utf8").split("\n")[1] === CLI_MARK
  } catch {
    return false
  }
}

/**
 * Writes each of `clis` in `bin`: a `sh` program that runs it with the running node, its
 * arguments passed on. A fake program a start made before that is no longer declared goes.
 */
const writeClis = (bin: string, clis: ReadonlyArray<IsolatedCli>): void => {
  const declared = new Set(clis.map((cli) => cli.name))
  for (const name of readdirSync(bin)) {
    if (!declared.has(name) && isFakeProgram(join(bin, name))) rmSync(join(bin, name))
  }
  for (const cli of clis) {
    const target = join(bin, cli.name)
    const text = [
      "#!/bin/sh",
      CLI_MARK,
      `exec ${shQuoted(process.execPath)} ${shQuoted(programFile(cli))} "$@"`,
      "",
    ].join("\n")
    // Written apart, then put in place at once: another start on the same home sees a whole file.
    const written = `${target}.${process.pid}.tmp`
    writeFileSync(written, text, { mode: 0o755 })
    renameSync(written, target)
  }
}

/**
 * `<home>/bin`: a link to the running node and to the person's git, the fake programs `clis`, and
 * nothing else of theirs. Made again at every start: a kept home whose node was upgraded away (a
 * dangling link), or that links another node than the server's, gets this one.
 */
const isolatedBin = (home: string, clis: ReadonlyArray<IsolatedCli>): string => {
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
  writeClis(bin, checkedClis(clis))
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
 * `PATH` the home's own `bin` (node, git, the fake programs `clis`) and the system's folders, never
 * a real `claude`, git commits as the sandbox. Claude Code gets the same.
 */
export const ChildEnvIsolated = (
  home: string,
  clis: ReadonlyArray<IsolatedCli> = [],
): Layer.Layer<ChildEnv> =>
  Layer.sync(ChildEnv, () => {
    const userHome = isolatedUserHome(home)
    mkdirSync(userHome, { recursive: true })
    const path = isolatedPath(isolatedBin(home, clis))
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
