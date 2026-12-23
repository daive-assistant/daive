import type { RepoSpec } from "@daive/sdk/sandbox"
import { ChildEnv } from "@daive/sdk/server"
import { Effect, FileSystem, Path, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

/**
 * The git repositories a sandbox's seeds make: a real repository under
 * `<home>/repos/<name>`, whose `origin` is a bare repository under `<home>/remotes/<group>/<name>.git`
 * (so its remote path reads `<group>/<name>`: `team/api`). Git runs with the
 * sandbox's own environment, which knows nothing of the person: no hooks, no global config, the
 * sandbox's identity.
 */

/** The fake group a seeded remote belongs to when its spec names none. */
export const SEED_GROUP = "team"

/** Git failed while seeding: the sandbox cannot start without its repositories. */
export class SeedGitFailed extends Schema.TaggedError<SeedGitFailed>()("SeedGitFailed", {
  message: Schema.String,
}) {}

/** Runs git in `cwd`, failing on any exit code but 0. */
const gitIn = (cwd: string, args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const childEnv = yield* ChildEnv
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make("git", [...args], { cwd, env: childEnv.forGit, extendEnv: false }),
    )
    const output = yield* handle.all.pipe(Stream.decodeText(), Stream.mkString)
    const code = yield* handle.exitCode
    if (code !== 0) {
      return yield* Effect.fail(
        new SeedGitFailed({
          message: `git ${args.join(" ")} ended with ${code}: ${output.trim()}`,
        }),
      )
    }
    return output
  }).pipe(
    Effect.scoped,
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(
        new SeedGitFailed({ message: `git ${args.join(" ")} could not run: ${error.message}` }),
      ),
    ),
  )

/** Writes `files` under `root`, folders made as needed. */
const writeFiles = (root: string, files: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(root, name)
      yield* fs.makeDirectory(path.dirname(file), { recursive: true })
      yield* fs.writeFileString(file, content)
    }
  }).pipe(Effect.mapError((error) => new SeedGitFailed({ message: error.message })))

/** Makes the repository of `spec` in `home`, with its branches; gives its folder. */
export const createRepo = (home: string, spec: RepoSpec) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const folder = path.join(home, "repos", spec.folder ?? spec.name)
    const remote = path.join(home, "remotes", spec.group ?? SEED_GROUP, `${spec.name}.git`)
    yield* fs
      .makeDirectory(path.dirname(remote), { recursive: true })
      .pipe(Effect.mapError((error) => new SeedGitFailed({ message: error.message })))
    yield* gitIn(home, ["init", "--quiet", "--bare", "--initial-branch=main", remote])
    yield* fs
      .makeDirectory(folder, { recursive: true })
      .pipe(Effect.mapError((error) => new SeedGitFailed({ message: error.message })))
    yield* gitIn(folder, ["init", "--quiet", "--initial-branch=main"])
    yield* writeFiles(folder, spec.files)
    yield* gitIn(folder, ["add", "--all"])
    yield* gitIn(folder, ["commit", "--quiet", "--message", spec.message ?? "Initial commit"])
    yield* gitIn(folder, ["remote", "add", "origin", remote])
    yield* gitIn(folder, ["push", "--quiet", "--set-upstream", "origin", "main"])
    for (const branch of spec.branches ?? []) {
      yield* gitIn(folder, ["switch", "--quiet", "--create", branch.name, "main"])
      yield* writeFiles(folder, branch.files)
      yield* gitIn(folder, ["add", "--all"])
      yield* gitIn(folder, [
        "commit",
        "--quiet",
        "--message",
        branch.message ?? `Work on ${branch.name}`,
      ])
      if (branch.pushed) {
        yield* gitIn(
          folder,
          branch.ref === undefined
            ? ["push", "--quiet", "--set-upstream", "origin", branch.name]
            : ["push", "--quiet", "origin", `${branch.name}:${branch.ref}`],
        )
      }
      yield* gitIn(folder, ["switch", "--quiet", "main"])
      if (branch.ref !== undefined) {
        yield* gitIn(folder, ["branch", "--quiet", "--delete", "--force", branch.name])
      }
    }
    // Main moves on once its branches are cut: a branch may then conflict with it for real.
    for (const commit of spec.later ?? []) {
      yield* writeFiles(folder, commit.files)
      yield* gitIn(folder, ["add", "--all"])
      yield* gitIn(folder, ["commit", "--quiet", "--message", commit.message])
    }
    if ((spec.later ?? []).length > 0) yield* gitIn(folder, ["push", "--quiet", "origin", "main"])
    return folder
  })
