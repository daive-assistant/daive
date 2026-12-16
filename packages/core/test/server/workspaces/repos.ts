import { Effect, FileSystem, Path } from "effect"
import { type GitOptions, GitRunner } from "../../../src/server/workspaces/index.ts"

/**
 * Real repositories for the workspaces tests, made through the `GitRunner` under test (so no hook
 * of the machine runs while they are made either).
 */

/** Runs git in `cwd`, failing on a non-zero exit; gives its output. */
export const git = (cwd: string, args: ReadonlyArray<string>, options?: GitOptions) =>
  Effect.flatMap(GitRunner, (runner) => runner.run(cwd, args, options)).pipe(
    Effect.map((output) => output.stdout),
  )

/** Writes `files` under `root`, folders made as needed. */
export const write = (root: string, files: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(root, name)
      yield* fs.makeDirectory(path.dirname(file), { recursive: true })
      yield* fs.writeFileString(file, content)
    }
  })

/** Commits `files` on the current branch of `repo`. */
export const commit = (repo: string, files: Readonly<Record<string, string>>, message = "Work") =>
  Effect.gen(function* () {
    yield* write(repo, files)
    yield* git(repo, ["add", "--all"])
    yield* git(repo, ["commit", "--quiet", "--message", message])
  })

/**
 * A repository `<root>/<name>` on `main` with one commit, whose `origin` is the bare repository
 * `<root>/remotes/<name>.git`, pushed. Gives both folders, resolved.
 */
export const makeRepo = (root: string, name: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const real = yield* fs.realPath(root)
    const repo = path.join(real, name)
    const origin = path.join(real, "remotes", `${name}.git`)
    yield* fs.makeDirectory(origin, { recursive: true })
    yield* git(origin, ["init", "--quiet", "--bare", "--initial-branch=main"])
    yield* fs.makeDirectory(repo, { recursive: true })
    yield* git(repo, ["init", "--quiet", "--initial-branch=main"])
    yield* commit(repo, { "README.md": `# ${name}\n` }, "Initial commit")
    yield* git(repo, ["remote", "add", "origin", origin])
    yield* git(repo, ["push", "--quiet", "--set-upstream", "origin", "main"])
    return { repo, origin }
  })

/** A second clone of `origin` at `<root>/<name>`, to push from as a colleague would. */
export const cloneOf = (root: string, origin: string, name: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const real = yield* fs.realPath(root)
    yield* git(real, ["clone", "--quiet", origin, name])
    return path.join(real, name)
  })
