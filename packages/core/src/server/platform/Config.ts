import { Socket } from "node:net"
import { resolve } from "node:path"
import { cwd } from "node:process"
import { fileURLToPath } from "node:url"
import { Config, Option, Redacted } from "effect"
import { PROJECT_STATE_FOLDER } from "../../project/index.ts"

/**
 * How this server is started: with `ChildEnv.ts`, the only reader of the environment of the
 * server process. Read once, by a composition root.
 */
export interface DaiveConfig {
  /** `DAIVE_HOME`; without it, the project's own state folder (`<project>/.daive`). */
  readonly home: string
  /**
   * `DAIVE_SERVER_PORT`, required: the `daive` command, which starts this server, gives the same
   * one to the interface it serves, whose proxy forwards the RPCs here.
   */
  readonly port: number
  /**
   * `DAIVE_WEB_DIST`, the folder of the built web interface: the server serves it too, one process
   * and one port. Without it, Vite serves the interface and forwards the RPCs here.
   */
  readonly webDist: Option.Option<string>
  /**
   * `DAIVE_WEB_PORT`, the port Vite serves the interface on when this server does not: its pages
   * may call this server (`LocalOnly`, `WebPort`).
   */
  readonly webPort: Option.Option<number>
  /** `DAIVE_PROJECT`: the folder of the project this server runs (`ProjectFolder`). */
  readonly project: string
}

/**
 * `DAIVE_PROJECT`, the folder this process works in without it: the project a server or a sandbox
 * runs, the folder that holds its `daive.config.ts`. Whoever starts the server names it; nothing
 * falls back to a project of the server's own.
 */
export const ProjectFolder: Config.Config<string> = Config.String("DAIVE_PROJECT").pipe(
  Config.withDefault(cwd()),
)

/** The core's own `package.json`: three folders up from `src/server/platform/`. */
export const CORE_PACKAGE = fileURLToPath(new URL("../../../package.json", import.meta.url))

export const DaiveConfig: Config.Config<DaiveConfig> = Config.all({
  home: Config.option(Config.String("DAIVE_HOME")),
  port: Config.Port("DAIVE_SERVER_PORT"),
  webDist: Config.option(Config.String("DAIVE_WEB_DIST")),
  webPort: Config.option(Config.Port("DAIVE_WEB_PORT")),
  project: ProjectFolder,
}).pipe(
  Config.map(
    (read): DaiveConfig => ({
      ...read,
      home: Option.getOrElse(read.home, () => resolve(read.project, PROJECT_STATE_FOLDER)),
    }),
  ),
)

/**
 * The argument that says this server's launcher hands it the run's access token on
 * `ACCESS_PIPE_FD` (the `daive` command's `ACCESS_PIPE_FLAG`): without it, that descriptor is never
 * read.
 */
export const ACCESS_PIPE_FLAG = "--access-pipe"

/**
 * The descriptor the token comes on: the fourth of the process (after stdin, stdout and stderr), a
 * pipe its launcher writes the token in once, then closes. Never the environment, which the system
 * keeps as the process started, for any process of the same user to read (`ps eww`).
 */
export const ACCESS_PIPE_FD = 3

/** What the `daive` command hands a server of its run. */
export interface Handed {
  /** The run's access token (`AccessToken`). */
  readonly access: Redacted.Redacted<string> | null
  /** Where the keeper of my secrets listens, and what this server proves itself with. */
  readonly keeper: { readonly port: number; readonly key: Redacted.Redacted<string> } | null
}

const NOTHING_HANDED: Handed = { access: null, keeper: null }

/** The first line is the token; the second, when there is one, the keeper's port and key. */
const handedOf = (text: string): Handed => {
  const [access = "", port = "", key = ""] = text.trim().split(/\s+/)
  return {
    access: access === "" ? null : Redacted.make(access),
    keeper: key === "" ? null : { port: Number(port), key: Redacted.make(key) },
  }
}

/**
 * What the `daive` command made for its run, read once from `ACCESS_PIPE_FD` when the process was
 * started with `ACCESS_PIPE_FLAG`, and the descriptor closed. Without a token, the server makes its
 * own, which only the link it prints opens; without a keeper, it has no secret. Once per process,
 * before anything else is started; the command writes the same to each server of its run, so that
 * the page it opened stays in, and the vault stays open, when the server starts again.
 */
export const takeHanded = (args: ReadonlyArray<string> = process.argv): Promise<Handed> => {
  if (!args.includes(ACCESS_PIPE_FLAG)) return Promise.resolve(NOTHING_HANDED)
  return new Promise((done) => {
    let pipe: Socket
    try {
      pipe = new Socket({ fd: ACCESS_PIPE_FD, readable: true, writable: false })
    } catch {
      return done(NOTHING_HANDED)
    }
    const chunks: Array<Buffer> = []
    const end = (handed: Handed) => {
      pipe.destroy()
      done(handed)
    }
    pipe.on("data", (chunk: Buffer) => chunks.push(chunk))
    pipe.on("end", () => end(handedOf(Buffer.concat(chunks).toString("utf8"))))
    pipe.on("error", () => end(NOTHING_HANDED))
  })
}

/** The access token alone: a sandbox has no keeper of its own. */
export const takeAccessToken = (
  args: ReadonlyArray<string> = process.argv,
): Promise<Redacted.Redacted<string> | null> => takeHanded(args).then(({ access }) => access)
