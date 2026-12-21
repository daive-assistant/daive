import { randomUUID } from "node:crypto"
import { type CheckoutDiff, Refused, type Snapshot, WorkspacesMessages } from "@daive/sdk/contracts"
import { Clock, Context, Effect, FileSystem, Layer, Option } from "effect"
import { Home } from "../../platform/index.ts"
import { isBinaryPatch, parseNumstat } from "../domain/numstat.ts"
import { parseStatus } from "../domain/porcelain.ts"
import {
  batchesOf,
  isSnapshotKey,
  isTreeId,
  parseNameStatus,
  SNAPSHOT_FILE_BYTES,
  snapshotPathsOf,
} from "../domain/snapshot.ts"
import {
  type GitFailed,
  type GitObjects,
  type GitOptions,
  type GitOutput,
  GitRunner,
} from "../ports/GitRunner.ts"

/** The folder of the home that holds one object store per key (a session). */
export const SNAPSHOTS_FOLDER = "snapshots"

/** A snapshot is taken in 10 s at most. */
const TAKE_WITHIN = "10 seconds"
/** Bounds of a diff between two snapshots: those of `GitReads.diff`. */
const DIFF_BYTES = 1024 * 1024
const DIFF_FILE_BYTES = 256 * 1024
const DIFF_FILES_AT_MOST = 300
/** `diff-tree` with nothing of the repository's own diff or text drivers. */
const DIFF_ARGS = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames"]

/**
 * Checkouts as they were, written in Daive's own object store (`<home>/snapshots/<key>/`, mode
 * `0700`), never in the repository: no ref, no index, no branch of it is touched. A snapshot is a
 * tree of the files the checkout holds, untracked ones included (those git does not ignore), its
 * commits readable through the repository's objects (an alternate, read only).
 */
export class GitSnapshots extends Context.Service<
  GitSnapshots,
  {
    /**
     * The checkout at `root` (its top) now, written under `key`: its changed and untracked files,
     * 300 at most, each of 1 MiB at most (the others keep the version of the checkout's index and
     * count in `skipped`). In 10 s at most.
     */
    readonly take: (root: string, key: string) => Effect.Effect<Snapshot, Refused>
    /** What changed from the tree `from` to the tree `to`, both of `key`'s store, with their patches. Bounded as `GitReads.diff`. */
    readonly diff: (
      root: string,
      key: string,
      from: string,
      to: string,
    ) => Effect.Effect<CheckoutDiff, Refused>
    /** The paths that differ from the tree `from` to the tree `to`. */
    readonly changedFiles: (
      root: string,
      key: string,
      from: string,
      to: string,
    ) => Effect.Effect<ReadonlySet<string>, Refused>
    /** Whether `tree` is a tree `key`'s store (or the repository) holds. */
    readonly has: (root: string, key: string, tree: string) => Effect.Effect<boolean>
    /**
     * Runs git in `root` with `key`'s store to write objects in, and the repository's to read
     * them from.
     */
    readonly run: (
      root: string,
      key: string,
      args: ReadonlyArray<string>,
      options?: GitOptions,
    ) => Effect.Effect<GitOutput, GitFailed>
    /** Deletes `key`'s store. */
    readonly forget: (key: string) => Effect.Effect<void>
    /** The keys that have a store. */
    readonly keys: Effect.Effect<ReadonlyArray<string>>
  }
>()("@daive/core/server/workspaces/GitSnapshots") {
  static readonly layer = Layer.effect(
    GitSnapshots,
    Effect.gen(function* () {
      const git = yield* GitRunner
      const fs = yield* FileSystem.FileSystem
      const home = yield* Home
      const folder = home.folder(SNAPSHOTS_FOLDER)

      const unreadable = (error: GitFailed | Refused) =>
        error instanceof Refused
          ? error
          : new Refused({
              message: WorkspacesMessages.text("gitUnreadable", { reason: error.message }),
            })

      /** `key`'s folder, made `0700` when missing. */
      const storeOf = (key: string) =>
        Effect.gen(function* () {
          if (!isSnapshotKey(key)) return yield* Effect.die(`not a snapshot key: ${key}`)
          const base = yield* folder
          yield* Effect.orDie(fs.chmod(base, 0o700))
          const dir = `${base}/${key}`
          yield* Effect.orDie(fs.makeDirectory(`${dir}/objects/info`, { recursive: true }))
          yield* Effect.orDie(fs.makeDirectory(`${dir}/objects/pack`, { recursive: true }))
          yield* Effect.orDie(fs.chmod(dir, 0o700))
          return dir
        })

      /** The repository's own folder of objects, and the checkout's index. */
      const pathsOf = (root: string) =>
        Effect.gen(function* () {
          const out = yield* git.run(root, [
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            "objects",
            "--git-path",
            "index",
          ])
          const [objects = "", index = ""] = out.stdout.split("\n").map((line) => line.trim())
          return { objects, index }
        })

      const objectsOf = (root: string, key: string, index?: string) =>
        Effect.gen(function* () {
          const dir = yield* storeOf(key)
          const { objects } = yield* pathsOf(root)
          return {
            store: `${dir}/objects`,
            alternate: objects,
            ...(index === undefined ? {} : { index }),
          } satisfies GitObjects
        })

      const run = Effect.fn("workspaces.GitSnapshots.run")(function* (
        root: string,
        key: string,
        args: ReadonlyArray<string>,
        options?: GitOptions,
      ) {
        const objects = yield* objectsOf(root, key)
        return yield* git.run(root, args, { ...options, objects })
      })

      const takeOnce = (root: string, key: string) =>
        Effect.gen(function* () {
          const dir = yield* storeOf(key)
          // The repository's objects, the checkout's index and the commit of HEAD, in one command
          // (exit 1: HEAD names no commit yet).
          const read = yield* git.run(
            root,
            [
              "rev-parse",
              "--path-format=absolute",
              "--git-path",
              "objects",
              "--git-path",
              "index",
              "--verify",
              "--quiet",
              "HEAD^{commit}",
            ],
            { okExitCodes: [0, 1] },
          )
          const [objects = "", index = "", commit = ""] = read.stdout
            .split("\n")
            .map((line) => line.trim())
          const head = read.exitCode === 0 && commit !== "" ? commit : null
          const copy = `${dir}/tmp-${randomUUID()}.index`
          const options = { objects: { store: `${dir}/objects`, alternate: objects, index: copy } }
          return yield* Effect.gen(function* () {
            // The checkout's index, copied: the real one is never written. The copy keeps its
            // times: git trusts an entry written before the index file, so a fresh time on the
            // copy would hide a file rewritten at its size in the second the index was written.
            if (yield* fs.exists(index).pipe(Effect.orElseSucceed(() => false))) {
              yield* Effect.orDie(fs.copyFile(index, copy))
              const info = yield* Effect.orDie(fs.stat(index))
              if (Option.isSome(info.mtime)) {
                const mtime = info.mtime.value
                const atime = Option.getOrElse(info.atime, () => mtime)
                yield* Effect.orDie(fs.utimes(copy, atime, mtime))
              }
            }
            const listed = yield* git.run(
              root,
              ["status", "--porcelain=v2", "-z", "--untracked-files=all", "--no-renames"],
              options,
            )
            const status = parseStatus(listed.stdout, listed.truncated, Number.MAX_SAFE_INTEGER)
            const { paths, beyond } = snapshotPathsOf(status.files)
            let skipped = beyond + (listed.truncated ? 1 : 0)
            const kept: Array<string> = []
            for (const path of paths) {
              const info = yield* Effect.option(fs.stat(`${root}/${path}`))
              // Gone since the status: `update-index --remove` takes it out.
              if (info._tag === "Some" && Number(info.value.size) > SNAPSHOT_FILE_BYTES) {
                skipped++
                continue
              }
              kept.push(path)
            }
            for (const batch of batchesOf(kept)) {
              yield* git.run(root, ["update-index", "--add", "--remove", "--", ...batch], options)
            }
            const written = yield* git.run(root, ["write-tree"], options)
            const tree = written.stdout.trim()
            if (!isTreeId(tree)) {
              return yield* new Refused({
                message: WorkspacesMessages.text("gitUnreadable", { reason: "write-tree" }),
              })
            }
            const at = yield* Clock.currentTimeMillis
            return { tree, head, root, at, skipped } satisfies Snapshot
          }).pipe(Effect.ensuring(fs.remove(copy, { force: true }).pipe(Effect.ignore)))
        })

      const take = Effect.fn("workspaces.GitSnapshots.take")(function* (root: string, key: string) {
        return yield* takeOnce(root, key).pipe(
          Effect.mapError(unreadable),
          Effect.timeoutOption(TAKE_WITHIN),
          Effect.flatMap(
            Option.match({
              onNone: () =>
                Effect.fail(
                  new Refused({
                    message: WorkspacesMessages.text("gitTimedOut", { command: "snapshot" }),
                  }),
                ),
              onSome: Effect.succeed,
            }),
          ),
        )
      })

      const trees = (from: string, to: string) =>
        isTreeId(from) && isTreeId(to)
          ? Effect.void
          : Effect.fail(
              new Refused({
                message: WorkspacesMessages.text("gitUnreadable", { reason: "not a tree" }),
              }),
            )

      const diff = Effect.fn("workspaces.GitSnapshots.diff")(function* (
        root: string,
        key: string,
        from: string,
        to: string,
      ) {
        yield* trees(from, to)
        return yield* Effect.gen(function* () {
          const objects = yield* objectsOf(root, key)
          const listed = yield* git.run(
            root,
            ["diff-tree", "-r", "--name-status", "-z", ...DIFF_ARGS, from, to],
            { objects },
          )
          const counted = yield* git.run(
            root,
            ["diff-tree", "-r", "--numstat", "-z", ...DIFF_ARGS, from, to],
            { objects },
          )
          const counts = parseNumstat(counted.stdout)
          const all = parseNameStatus(listed.stdout)
          let truncated = listed.truncated || all.length > DIFF_FILES_AT_MOST
          let budget = DIFF_BYTES
          const files = []
          for (const file of all.slice(0, DIFF_FILES_AT_MOST)) {
            const cap = Math.min(DIFF_FILE_BYTES, budget)
            const read =
              cap <= 0
                ? null
                : yield* git
                    .run(root, ["diff-tree", "-r", "-p", ...DIFF_ARGS, from, to, "--", file.path], {
                      objects,
                      maxBytes: cap,
                    })
                    .pipe(Effect.option, Effect.map(Option.getOrNull))
            const cut = read === null || read.truncated
            const patch = cut || read === null ? null : read.stdout
            budget -= read?.stdout.length ?? 0
            const binary = patch !== null && isBinaryPatch(patch)
            const lines = counts.get(file.path) ?? null
            truncated ||= cut
            files.push({
              path: file.path,
              status: file.status,
              additions: lines?.additions ?? 0,
              deletions: lines?.deletions ?? 0,
              patch: binary ? null : patch,
              truncated: cut,
            })
          }
          return { files, truncated } satisfies CheckoutDiff
        }).pipe(Effect.mapError(unreadable))
      })

      const changedFiles = Effect.fn("workspaces.GitSnapshots.changedFiles")(function* (
        root: string,
        key: string,
        from: string,
        to: string,
      ) {
        yield* trees(from, to)
        const objects = yield* objectsOf(root, key).pipe(Effect.mapError(unreadable))
        const listed = yield* git
          .run(root, ["diff-tree", "-r", "--name-only", "-z", ...DIFF_ARGS, from, to], { objects })
          .pipe(Effect.mapError(unreadable))
        return new Set(listed.stdout.split("\0").filter((path) => path !== ""))
      })

      const has = Effect.fn("workspaces.GitSnapshots.has")(function* (
        root: string,
        key: string,
        tree: string,
      ) {
        if (!isTreeId(tree)) return false
        return yield* run(root, key, ["cat-file", "-e", `${tree}^{tree}`], {
          okExitCodes: [0, 1, 128],
        }).pipe(
          Effect.map((out) => out.exitCode === 0),
          Effect.orElseSucceed(() => false),
        )
      })

      return GitSnapshots.of({
        take,
        diff,
        changedFiles,
        has,
        run,
        forget: Effect.fn("workspaces.GitSnapshots.forget")(function* (key: string) {
          if (!isSnapshotKey(key)) return
          yield* fs
            .remove(`${yield* folder}/${key}`, { recursive: true, force: true })
            .pipe(Effect.ignore)
        }),
        keys: Effect.gen(function* () {
          const names = yield* fs.readDirectory(yield* folder).pipe(Effect.orElseSucceed(() => []))
          return names.filter(isSnapshotKey)
        }).pipe(Effect.withSpan("workspaces.GitSnapshots.keys")),
      })
    }),
  )
}
