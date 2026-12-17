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
 * `DAIVE_ACCESS_TOKEN`, the access token the `daive` command made for its run (`AccessToken`):
 * taken out of this process's environment as it is read, before anything else reads it, so that
 * no plugin and no child ever sees it. `null` when this process was given none: it makes its own.
 * Once per process; the command gives the same token to each server of its run, so that the page
 * it opened stays in when the server starts again.
 */
export const takeAccessToken = (): Redacted.Redacted<string> | null => {
  const given = process.env.DAIVE_ACCESS_TOKEN
  delete process.env.DAIVE_ACCESS_TOKEN
  return given === undefined || given === "" ? null : Redacted.make(given)
}
