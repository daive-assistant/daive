import { createHash } from "node:crypto"
import {
  type ClashBlockText,
  type ClashFile,
  isRealClash,
  isTextKey,
  RADAR_LIMITS,
  RadarMessages,
  type RadarStatus,
  type Refused,
  type Text,
} from "@daive/sdk/contracts"
import { Context, Data, Effect, FileSystem, Layer } from "effect"
import { Home } from "../../platform/index.ts"
import {
  type GitFailed,
  type GitOptions,
  GitReads,
  GitSnapshots,
  SNAPSHOTS_FOLDER,
} from "../../workspaces/index.ts"
import { blocksOf, rawBlocksOf } from "../domain/blocks.ts"
import { conflictedPaths, kindOf, parseMergeTree } from "../domain/mergeTree.ts"

/** Every git command of the radar ends within 10 s. */
const WITHIN = "10 seconds"
/** A file is read up to 256 KiB. */
const FILE_BYTES = 256 * 1024
const DIFF_ARGS = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames"]
/** What each cache keeps at most, the oldest out first. */
const CACHED = 2_000

/** A folder as the radar read it: its snapshot, in its workspace's store. */
export interface RadarSnapshot {
  readonly folder: string
  readonly tree: string
  readonly head: string | null
  readonly branch: string | null
  readonly skipped: number
}

/** What one dry merge of two folders found. */
export type Reading =
  /** No HEAD on a side, or no merge base: the pair is not compared. */
  | { readonly _tag: "Skip" }
  | { readonly _tag: "Clean"; readonly base: string }
  | {
      readonly _tag: "Clash"
      readonly base: string
      readonly files: ReadonlyArray<ClashFile>
      readonly moreFiles: number
      /** The blocks' texts, kept in memory: opening the card runs no git. */
      readonly texts: ReadonlyArray<ClashBlockText>
      readonly seen: string
    }

/** Git could not read a folder: it took too long (`slow`), or failed, or its output was cut. */
export class RadarGitFailed extends Data.TaggedError("RadarGitFailed")<{
  readonly slow: boolean
}> {}

/** The key of a workspace's store of snapshots. */
export const storeKeyOf = (workspace: string) => `radar-${workspace}`

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex")

/** The id of the collision of `a` and `b` (`a` < `b`) in `workspace`. */
export const collisionIdOf = (workspace: string, a: string, b: string) =>
  `${workspace}:${sha1(`${a}\0${b}`).slice(0, 12)}`

/** The fingerprint of what a collision shows: paths and kinds, and its blocks' two texts. */
export const seenOf = (
  files: ReadonlyArray<ClashFile>,
  texts: ReadonlyArray<ClashBlockText>,
): string =>
  sha1(
    JSON.stringify([
      files.map((file) => [file.path, file.kind]),
      texts.map((text) => [text.path, text.index, text.a.text, text.b.text]),
    ]),
  )

const timedOut = (message: Text) =>
  isTextKey(message) && message.key === "core.workspaces.gitTimedOut"

const failedOf = (error: GitFailed | Refused) =>
  new RadarGitFailed({ slow: timedOut(error.message) })

/** A map that keeps its last `CACHED` entries. */
const cacheOf = <A>() => {
  const map = new Map<string, A>()
  return {
    get: (key: string) => map.get(key),
    set: (key: string, value: A) => {
      map.delete(key)
      map.set(key, value)
      while (map.size > CACHED) map.delete(map.keys().next().value ?? "")
    },
    clear: () => map.clear(),
  }
}

/**
 * The git of the radar: snapshots of folders in a store of Daive's own per workspace
 * (`GitSnapshots`, key `radar-<workspace>`), and the dry merge of two of them (`git merge-tree`,
 * whose merge drivers `NodeGit` keeps off). Nothing is written in a repository, and nothing of a
 * repository's config runs.
 */
export class DryMerges extends Context.Service<
  DryMerges,
  {
    /** The top of the checkout `path` is in; `null` when none. */
    readonly top: (path: string) => Effect.Effect<string | null>
    /** The folder now, in its workspace's store. */
    readonly snapshot: (
      workspace: string,
      folder: string,
    ) => Effect.Effect<RadarSnapshot, RadarGitFailed>
    /** The dry merge of `a` and `b`, the paths `ignored` left out. */
    readonly compare: (
      workspace: string,
      a: RadarSnapshot,
      b: RadarSnapshot,
      ignored: (path: string) => boolean,
    ) => Effect.Effect<Reading, RadarGitFailed>
    /** Whether this git merges trees: `On`, or `Off` with what `git version` says. */
    readonly probe: (workspace: string, folder: string) => Effect.Effect<RadarStatus>
    /** Deletes the store of `workspace`, or every store of the radar, and the caches over it. */
    readonly forget: (workspace: string | null) => Effect.Effect<void>
    /** The bytes the store of `workspace` holds. */
    readonly storeBytes: (workspace: string) => Effect.Effect<number>
  }
>()("@daive/core/server/radar/DryMerges") {
  static readonly layer = Layer.effect(
    DryMerges,
    Effect.gen(function* () {
      const reads = yield* GitReads
      const snapshots = yield* GitSnapshots
      const fs = yield* FileSystem.FileSystem
      const home = yield* Home
      const tops = cacheOf<string | null>()
      const bases = cacheOf<string | null>()
      const changed = cacheOf<ReadonlySet<string>>()

      const run = (
        root: string,
        workspace: string,
        args: ReadonlyArray<string>,
        options?: GitOptions,
      ) =>
        snapshots
          .run(root, storeKeyOf(workspace), args, { timeout: WITHIN, ...options })
          .pipe(Effect.mapError(failedOf))

      /** The blob `spec` (`<tree>:<path>`), or `null` when there is none. */
      const blob = (root: string, workspace: string, spec: string) =>
        run(root, workspace, ["cat-file", "blob", spec], {
          okExitCodes: [0, 128],
          maxBytes: FILE_BYTES,
        }).pipe(Effect.map((out) => (out.exitCode === 0 ? out.stdout : null)))

      const mergeBase = (root: string, workspace: string, a: string, b: string) =>
        Effect.gen(function* () {
          const key = `${a}:${b}`
          const known = bases.get(key)
          if (known !== undefined) return known
          const out = yield* run(root, workspace, ["merge-base", a, b], { okExitCodes: [0, 1] })
          const base = out.exitCode === 0 ? out.stdout.trim() || null : null
          bases.set(key, base)
          return base
        })

      const changedFrom = (root: string, workspace: string, base: string, tree: string) =>
        Effect.gen(function* () {
          const key = `${base}:${tree}`
          const known = changed.get(key)
          if (known !== undefined) return known
          const out = yield* run(root, workspace, [
            "diff-tree",
            "-r",
            "--name-only",
            "-z",
            ...DIFF_ARGS,
            base,
            tree,
          ])
          if (out.truncated) return yield* new RadarGitFailed({ slow: false })
          const paths = new Set(out.stdout.split("\0").filter((path) => path !== ""))
          changed.set(key, paths)
          return paths
        })

      const snapshot = Effect.fn("radar.DryMerges.snapshot")(function* (
        workspace: string,
        folder: string,
      ) {
        const taken = yield* snapshots
          .take(folder, storeKeyOf(workspace))
          .pipe(Effect.mapError(failedOf))
        const branch = yield* run(
          folder,
          workspace,
          ["symbolic-ref", "--quiet", "--short", "HEAD"],
          {
            okExitCodes: [0, 1, 128],
          },
        ).pipe(Effect.map((out) => (out.exitCode === 0 ? out.stdout.trim() || null : null)))
        return {
          folder,
          tree: taken.tree,
          head: taken.head,
          branch,
          skipped: taken.skipped,
        } satisfies RadarSnapshot
      })

      const compare = Effect.fn("radar.DryMerges.compare")(function* (
        workspace: string,
        a: RadarSnapshot,
        b: RadarSnapshot,
        ignored: (path: string) => boolean,
      ) {
        if (a.head === null || b.head === null) return { _tag: "Skip" } satisfies Reading
        const root = a.folder
        const base = yield* mergeBase(root, workspace, a.head, b.head)
        if (base === null) return { _tag: "Skip" } satisfies Reading
        // The filter: paths changed on both sides, the ignored left out.
        const fromA = yield* changedFrom(root, workspace, base, a.tree)
        const fromB = yield* changedFrom(root, workspace, base, b.tree)
        const both = [...fromA].filter((path) => fromB.has(path) && !ignored(path))
        if (both.length === 0) return { _tag: "Clean", base } satisfies Reading
        const merged = yield* run(
          root,
          workspace,
          [
            "merge-tree",
            "--write-tree",
            "-z",
            "--messages",
            `--merge-base=${base}`,
            a.tree,
            b.tree,
          ],
          { okExitCodes: [0, 1] },
        )
        // Read before the code: a cut output says 0, and would pass for a clean merge.
        if (merged.truncated) return yield* new RadarGitFailed({ slow: false })
        if (merged.exitCode === 0) return { _tag: "Clean", base } satisfies Reading
        const output = parseMergeTree(merged.stdout)
        if (output === null) return yield* new RadarGitFailed({ slow: false })
        const paths = conflictedPaths(output, ignored)
        if (paths.length === 0) return { _tag: "Clean", base } satisfies Reading
        const read = paths.slice(0, RADAR_LIMITS.files)
        const files: Array<{ file: ClashFile; texts: ReadonlyArray<ClashBlockText> }> = []
        for (const path of read) {
          const result = yield* blob(root, workspace, `${output.tree}:${path.path}`)
          const ours = result !== null && rawBlocksOf(result, a.tree, b.tree).length > 0
          const kind = kindOf(path, ours)
          if (kind !== "content" && kind !== "addAdd") {
            files.push({ file: { path: path.path, kind, blocks: [], moreBlocks: 0 }, texts: [] })
            continue
          }
          const fileA = yield* blob(root, workspace, `${a.tree}:${path.path}`)
          const fileB = yield* blob(root, workspace, `${b.tree}:${path.path}`)
          const placed = blocksOf({
            merged: result ?? "",
            treeA: a.tree,
            treeB: b.tree,
            fileA,
            fileB,
            withBase: kind === "content",
          })
          files.push({
            file: {
              path: path.path,
              kind,
              blocks: placed.blocks.map(({ a, b, bothAdded }) => ({ a, b, bothAdded })),
              moreBlocks: placed.moreBlocks,
            },
            texts: placed.blocks.map((block, index) => ({
              path: path.path,
              index,
              a: block.text.a,
              b: block.text.b,
              base: block.text.base,
            })),
          })
        }
        // Real clashes first, in git's order.
        const ordered = [
          ...files.filter(({ file }) => isRealClash(file)),
          ...files.filter(({ file }) => !isRealClash(file)),
        ]
        const clashFiles = ordered.map(({ file }) => file)
        const texts = ordered.flatMap(({ texts }) => texts)
        return {
          _tag: "Clash",
          base,
          files: clashFiles,
          moreFiles: paths.length - read.length,
          texts,
          seen: seenOf(clashFiles, texts),
        } satisfies Reading
      })

      const probe = Effect.fn("radar.DryMerges.probe")(function* (
        workspace: string,
        folder: string,
      ) {
        const empty = yield* run(folder, workspace, [
          "hash-object",
          "-t",
          "tree",
          "--no-filters",
          "/dev/null",
        ]).pipe(Effect.option)
        if (empty._tag === "None") {
          return { _tag: "Off", reason: RadarMessages.text("gitMissing") } satisfies RadarStatus
        }
        const tree = empty.value.stdout.trim()
        const tried = yield* run(
          folder,
          workspace,
          ["merge-tree", "--write-tree", `--merge-base=${tree}`, tree, tree],
          { okExitCodes: [0, 1, 128, 129] },
        ).pipe(Effect.option)
        if (tried._tag === "Some" && tried.value.exitCode === 0) {
          return { _tag: "On" } satisfies RadarStatus
        }
        const said = yield* run(folder, workspace, ["version"]).pipe(Effect.option)
        const version =
          said._tag === "Some" ? (/git version (\S+)/.exec(said.value.stdout)?.[1] ?? "?") : "?"
        return {
          _tag: "Off",
          reason: RadarMessages.text("gitTooOld", { version }),
        } satisfies RadarStatus
      })

      const forget = Effect.fn("radar.DryMerges.forget")(function* (workspace: string | null) {
        const keys =
          workspace === null
            ? (yield* snapshots.keys).filter((key) => key.startsWith("radar-"))
            : [storeKeyOf(workspace)]
        for (const key of keys) yield* snapshots.forget(key)
        bases.clear()
        changed.clear()
      })

      const sizeOf = (path: string): Effect.Effect<number> =>
        Effect.gen(function* () {
          const info = yield* Effect.option(fs.stat(path))
          if (info._tag === "None") return 0
          if (info.value.type !== "Directory") return Number(info.value.size)
          const names = yield* fs.readDirectory(path).pipe(Effect.orElseSucceed(() => []))
          let total = 0
          for (const name of names) total += yield* sizeOf(`${path}/${name}`)
          return total
        })

      return DryMerges.of({
        top: Effect.fn("radar.DryMerges.top")(function* (path: string) {
          const known = tops.get(path)
          if (known !== undefined) return known
          const found = yield* reads.root(path)
          const real =
            found === null
              ? null
              : yield* fs.realPath(found).pipe(Effect.orElseSucceed(() => found))
          tops.set(path, real)
          return real
        }),
        snapshot,
        compare,
        probe,
        forget,
        storeBytes: Effect.fn("radar.DryMerges.storeBytes")(function* (workspace: string) {
          const folder = yield* home.folder(SNAPSHOTS_FOLDER)
          return yield* sizeOf(`${folder}/${storeKeyOf(workspace)}`)
        }),
      })
    }),
  )
}
