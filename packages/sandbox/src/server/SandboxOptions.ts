import { parseArgs } from "node:util"
import { Schema } from "effect"

/**
 * What a sandbox seeds into a new home: nothing of the person's, a Daive ready to show, or that
 * Daive with a long past to measure it on (`heavy`: `ready`, and the files of `HEAVY`).
 */
export type SeedProfile = "empty" | "ready" | "heavy"
export const SEED_PROFILES: ReadonlyArray<SeedProfile> = ["empty", "ready", "heavy"]

/**
 * The base a plugin's seed is given (`SeedContext.profile`): `heavy` is `ready` to a plugin, whose
 * own world does not grow with it.
 */
export const pluginProfileOf = (profile: SeedProfile): "empty" | "ready" =>
  profile === "empty" ? "empty" : "ready"

/** The pace of the scripted Claude Code when nothing says another, in milliseconds per step. */
export const DEFAULT_PACE_MS = 400

/** A seed's name: a base, or the name of its folder. */
export const SEED_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

/**
 * The code a sandbox exits with when it was asked to start again on a new home (`RestartSandbox`):
 * the launcher that gave `--restart-file` reads the seed written there (`{"seed"}`) and starts a
 * sandbox again on a new home seeded with it.
 */
export const RESTART_EXIT_CODE = 75

/** How a sandbox is started. */
export interface SandboxOptions {
  /** `--port`: 0, the default, takes a free one. */
  readonly port: number
  /** `--home`: a folder of its own, checked; a temporary one otherwise. */
  readonly home: string | null
  /** `--keep`: the temporary home stays after the sandbox stops. */
  readonly keep: boolean
  /** `--json`: one line once it listens, for the programs that start it. */
  readonly json: boolean
  /** `--web-dist`: the built web interface, served on the same port. */
  readonly webDist: string | null
  /** `--web-port`: the port another server serves the interface on, whose pages may call it. */
  readonly webPort: number | null
  /** `--vault-port`: the port the vault's own page is served on; a free one without. */
  readonly vaultPort: number
  /** `--seed`: what a new home is seeded with, a base or a seed of the project (`resolveSeed`). */
  readonly seed: string
  /** `--pace`: milliseconds before each scripted step. */
  readonly pace: number
  /**
   * `--restart-file`: where a restart writes the seed it asks for, before the sandbox exits with
   * `RESTART_EXIT_CODE`. Without it, a restart is refused.
   */
  readonly restartFile: string | null
}

/**
 * `happen <cue> [--args <json>] [--url <url> [--access-file <file>] | --state <file>]`: a cue sent
 * to a running sandbox, the one at `--url`, or the one whose launcher wrote `--state`
 * (`.daive-sandbox.json`, whose `url` and `accessFile` it reads). The sandbox answers only with
 * its run's access token, read from the file its launcher wrote (`--access-file`, or the run
 * file's `accessFile`).
 */
export interface HappenOptions {
  readonly cue: string
  readonly args: string | null
  readonly url: string | null
  readonly state: string | null
  /** `--access-file`: the file that holds the sandbox's access token, with `--url`. */
  readonly accessFile: string | null
}

/** What the command line asks: a sandbox, or a cue sent to one. */
export type SandboxCommand =
  | { readonly _tag: "Serve"; readonly options: SandboxOptions }
  | { readonly _tag: "Happen"; readonly options: HappenOptions }

/** What a sandbox was started with, or why it was not: said as is to whoever typed it. */
export class SandboxUsageError extends Schema.TaggedError<SandboxUsageError>()(
  "SandboxUsageError",
  { message: Schema.String },
) {}

const USAGE = `Usage:
  sandbox [--port <n>] [--home <folder>] [--keep] [--json] [--web-dist <folder>]
          [--web-port <n>] [--vault-port <n>] [--seed <name>] [--pace <ms>] [--restart-file <file>]
  sandbox happen <cue> [--args <json>] [--url <url> [--access-file <file>] | --state <file>]
A seed is empty, ready, heavy, or a folder of the project's fixtures/seeds.`

const usage = (problem: string) => new SandboxUsageError({ message: `${problem}\n${USAGE}` })

/** A port: a whole number from `lowest` to 65535. */
const portOf = (name: string, value: string, lowest: number): number => {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < lowest || parsed > 65535) {
    throw usage(`--${name} takes a port number, not ${value}.`)
  }
  return parsed
}

/** A count of milliseconds: a whole number from 0. */
const millisOf = (name: string, value: string): number => {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw usage(`--${name} takes a whole number of milliseconds, not ${value}.`)
  }
  return parsed
}

const parse = (args: ReadonlyArray<string>) =>
  parseArgs({
    args: [...args],
    allowPositionals: true,
    strict: true,
    options: {
      port: { type: "string" },
      home: { type: "string" },
      keep: { type: "boolean" },
      json: { type: "boolean" },
      "web-dist": { type: "string" },
      "web-port": { type: "string" },
      "vault-port": { type: "string" },
      seed: { type: "string" },
      pace: { type: "string" },
      "restart-file": { type: "string" },
      args: { type: "string" },
      url: { type: "string" },
      state: { type: "string" },
      "access-file": { type: "string" },
    },
  })

/**
 * The command `args` (without node and the script) ask for. Throws `SandboxUsageError`, with the
 * usage, for anything it does not understand. Pure.
 */
export const parseSandboxCommand = (args: ReadonlyArray<string>): SandboxCommand => {
  let parsed: ReturnType<typeof parse>
  try {
    parsed = parse(args)
  } catch (error) {
    throw usage(error instanceof Error ? error.message : String(error))
  }
  const { values, positionals } = parsed
  if (positionals[0] === "happen") {
    const cue = positionals[1]
    if (cue === undefined || positionals.length > 2) throw usage("happen takes one cue.")
    if (values.url !== undefined && values.state !== undefined) {
      throw usage("happen takes --url or --state, not both.")
    }
    if (values["access-file"] !== undefined && values.url === undefined) {
      throw usage("--access-file goes with --url: the run file of --state names its own.")
    }
    return {
      _tag: "Happen",
      options: {
        cue,
        args: values.args ?? null,
        url: values.url ?? null,
        state: values.state ?? null,
        accessFile: values["access-file"] ?? null,
      },
    }
  }
  if (positionals.length > 0) throw usage(`Unknown command ${positionals[0]}.`)
  for (const name of ["args", "url", "state", "access-file"] as const) {
    if (values[name] !== undefined) throw usage(`--${name} is an option of happen.`)
  }
  const seed = values.seed ?? "empty"
  if (!SEED_NAME.test(seed)) throw usage(`--seed takes the name of a seed, not ${seed}.`)
  return {
    _tag: "Serve",
    options: {
      port: values.port === undefined ? 0 : portOf("port", values.port, 0),
      home: values.home ?? null,
      keep: values.keep ?? false,
      json: values.json ?? false,
      webDist: values["web-dist"] ?? null,
      webPort: values["web-port"] === undefined ? null : portOf("web-port", values["web-port"], 1),
      vaultPort:
        values["vault-port"] === undefined ? 0 : portOf("vault-port", values["vault-port"], 0),
      seed,
      pace: values.pace === undefined ? DEFAULT_PACE_MS : millisOf("pace", values.pace),
      restartFile: values["restart-file"] ?? null,
    },
  }
}
