import { PATH_COMPLETIONS_AT_MOST, type PathCompletion, type Refused } from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import { Clock, Context, Effect, FileSystem, Layer, Path } from "effect"
import { Confinement } from "../../platform/index.ts"
import { GitRunner } from "../../workspaces/index.ts"
import {
  listingOf,
  projectPaths,
  rankPaths,
  splitQuery,
  startsLike,
} from "../domain/pathCompletion.ts"
import { HeldSessions } from "./HeldSessions.ts"

/** How long the files of a project are kept between two queries: one `@` typed letter by letter. */
const PROJECT_KEPT_MS = 15_000
/** At most this many names of one folder are looked at (a `stat` each). */
const NAMES_AT_MOST = 400

/**
 * What `@` completes in a session's composer (`ListSessionPaths`): names of files and folders,
 * never a file's content. A query with a `/` lists that folder; one without searches the files
 * git knows in the session's folder (tracked, and untracked but not ignored), or its own names
 * when it is not a repository. Never a folder `Confinement` does not allow (a sandbox's home).
 */
export class PathCompletions extends Context.Service<
  PathCompletions,
  {
    readonly list: (
      session: string,
      query: string,
    ) => Effect.Effect<ReadonlyArray<PathCompletion>, Refused>
  }
>()("@daive/core/server/sessions/PathCompletions") {
  static readonly layer = Layer.effect(
    PathCompletions,
    Effect.gen(function* () {
      const sessions = yield* HeldSessions
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const git = yield* GitRunner
      const confinement = yield* Confinement
      const home = (yield* ChildEnv).base.HOME ?? "/"
      const projects = new Map<
        string,
        { at: number; paths: ReadonlyArray<PathCompletion> | null }
      >()

      /**
       * The names of `folder` that start like `name`, each marked when it is a folder; none when
       * it cannot be read.
       */
      const namesOf = (folder: string, name: string) =>
        fs.readDirectory(folder).pipe(
          Effect.map((names) => names.filter((one) => startsLike(one, name))),
          Effect.flatMap((names) =>
            Effect.forEach(
              names.slice(0, NAMES_AT_MOST),
              (one) =>
                fs.stat(path.join(folder, one)).pipe(
                  Effect.map((info) => ({ name: one, folder: info.type === "Directory" })),
                  Effect.orElseSucceed(() => ({ name: one, folder: false })),
                ),
              { concurrency: 16 },
            ),
          ),
          Effect.orElseSucceed(() => []),
        )

      /** The files git knows in `cwd`, with their folders; `null` when it is not a repository. */
      const projectOf = (cwd: string) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const kept = projects.get(cwd)
          if (kept !== undefined && now - kept.at < PROJECT_KEPT_MS) return kept.paths
          const paths = yield* git
            .run(cwd, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
              timeout: "5 seconds",
            })
            .pipe(
              Effect.map((output) => {
                const files = output.stdout.split("\0").filter((file) => file !== "")
                // A cut output ends in the middle of a path.
                return projectPaths(output.truncated ? files.slice(0, -1) : files)
              }),
              Effect.orElseSucceed(() => null),
            )
          projects.set(cwd, { at: now, paths })
          return paths
        })

      return PathCompletions.of({
        list: Effect.fn("sessions.PathCompletions.list")(function* (id, query) {
          const { cwd } = yield* sessions.get(id)
          const { folder, name } = splitQuery(query)
          if (folder === "" && name !== "" && !name.startsWith(".")) {
            const project = yield* projectOf(cwd)
            if (project !== null) return rankPaths(project, name, PATH_COMPLETIONS_AT_MOST)
          }
          const at =
            folder === ""
              ? cwd
              : folder.startsWith("~/")
                ? path.join(home, folder.slice(2))
                : path.resolve(cwd, folder)
          yield* confinement.check(at)
          const entries = yield* namesOf(at, name)
          return listingOf(folder, name, entries, PATH_COMPLETIONS_AT_MOST)
        }),
      })
    }),
  )
}
