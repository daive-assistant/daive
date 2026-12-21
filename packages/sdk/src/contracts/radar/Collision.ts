import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { WorkspaceId } from "../workspaces/Workspace.ts"

/**
 * The collision radar (`radar/` of the core): two of my sessions that change the same lines in two
 * checkouts of one repository, as the merge of their branches would stop on them. A dry merge
 * (`git merge-tree`) of snapshots taken in Daive's own store: the repository is never written.
 */

/** The bounds of what the radar keeps and shows. */
export const RADAR_LIMITS = {
  /** Folders watched per workspace: the awake first, then the most recent. */
  folders: 12,
  /** Files of a collision; beyond, `moreFiles`. */
  files: 20,
  /** Blocks of a file; beyond, `moreBlocks`. */
  blocksPerFile: 10,
  /** Lines and bytes of a block's side, then `cut`. */
  blockLines: 40,
  blockBytes: 2_048,
  /** Characters of what Tell both sends. */
  tellChars: 20_000,
  /** Patterns of a workspace's ignore list, and characters of one. */
  ignore: 100,
  pattern: 200,
} as const

/**
 * Paths the radar ignores unless a workspace gives one back (`!pattern`): globs from the
 * repository's top, where two sessions adding lines never matter.
 */
export const DEFAULT_RADAR_IGNORE: ReadonlyArray<string> = [
  "**/pnpm-lock.yaml",
  "**/package-lock.json",
  "**/yarn.lock",
  "**/bun.lock*",
  "**/Cargo.lock",
  "**/go.sum",
  "**/poetry.lock",
  "**/uv.lock",
  "**/Gemfile.lock",
  "**/composer.lock",
  "**/CHANGELOG.md",
  "**/__snapshots__/**",
  "**/*.snap",
  "**/*.min.*",
]

/** `path` as an ignore pattern that matches it alone: its special characters protected. */
export const exactIgnorePattern = (path: string): string => path.replace(/[\\*?!]/g, "\\$&")

/** A worktree, or the workspace's own folder, on one side of a collision. */
export const ClashSide = Schema.Struct({
  /** Its top, as a realpath. */
  folder: Schema.String,
  /** `null`: a detached HEAD. */
  branch: Schema.NullOr(Schema.String),
  /** The sessions held there, the most recently updated first; never empty. */
  sessions: Schema.Array(Schema.String),
})
export type ClashSide = typeof ClashSide.Type

/** Where a block sits in one side's file: 1-based; `line` `null` when it was not found (or is empty). */
export const BlockPlace = Schema.Struct({ line: Schema.NullOr(Schema.Int), lines: Schema.Int })
export type BlockPlace = typeof BlockPlace.Type

export const ClashBlock = Schema.Struct({
  a: BlockPlace,
  b: BlockPlace,
  /** The base has the file and nothing there: both sides only added. Never raises the chip. */
  bothAdded: Schema.Boolean,
})
export type ClashBlock = typeof ClashBlock.Type

/**
 * How a file clashes: the same lines changed (`content`), a file created on both sides
 * (`addAdd`), deleted on one side and changed on the other (`modifyDelete`), anything else git
 * stops on (`other`: binary, mode, rename).
 */
export const ClashKind = Schema.Literals(["content", "addAdd", "modifyDelete", "other"])
export type ClashKind = typeof ClashKind.Type

export const ClashFile = Schema.Struct({
  /** From the repository's top, as git gives it. */
  path: Schema.String,
  kind: ClashKind,
  /** `content` and `addAdd` only. */
  blocks: Schema.Array(ClashBlock),
  moreBlocks: Schema.Int,
})
export type ClashFile = typeof ClashFile.Type

/** When I told both sides, and which one keeps the lines. */
export const Told = Schema.Struct({ at: Schema.Number, keeps: Schema.Literals(["a", "b"]) })
export type Told = typeof Told.Type

export const Collision = Schema.Struct({
  /** `"<workspace>:"` and 12 characters of the sha1 of `a.folder + "\0" + b.folder`; `a` < `b`. */
  id: Schema.String,
  workspace: WorkspaceId,
  a: ClashSide,
  b: ClashSide,
  /** The merge base commit. */
  base: Schema.String,
  /** Real clashes first. */
  files: Schema.Array(ClashFile),
  moreFiles: Schema.Int,
  /** The first of the two readings that opened it. */
  since: Schema.Number,
  checkedAt: Schema.Number,
  /** The sha1 of each file's path and kind, and of its blocks' two texts (`bothAdded` left out). */
  seen: Schema.String,
  told: Schema.NullOr(Told),
})
export type Collision = typeof Collision.Type

/** A folder the radar watches, and how it goes there. */
export const RadarFolder = Schema.Struct({
  workspace: WorkspaceId,
  folder: Schema.String,
  branch: Schema.NullOr(Schema.String),
  /** `slow`: git took more than 10 s twice in a row; `unreadable`: git could not read it. */
  state: Schema.Literals(["watching", "slow", "unreadable"]),
  /** Files the snapshot left out (over 1 MiB, beyond 300). */
  skipped: Schema.Int,
})
export type RadarFolder = typeof RadarFolder.Type

export const RadarStatus = Schema.TaggedUnion({ On: {}, Off: { reason: Text } })
export type RadarStatus = typeof RadarStatus.Type

/** What the radar sees now. */
export const RadarState = Schema.Struct({
  status: RadarStatus,
  folders: Schema.Array(RadarFolder),
  /** Folders beyond `RADAR_LIMITS.folders`, per workspace. */
  leftOut: Schema.Array(Schema.Struct({ workspace: WorkspaceId, count: Schema.Int })),
  collisions: Schema.Array(Collision),
})
export type RadarState = typeof RadarState.Type

/** One side of a block, bounded. */
export const BlockText = Schema.Struct({ text: Schema.String, cut: Schema.Boolean })
export type BlockText = typeof BlockText.Type

/** A block's three parts, as the last check read them. */
export const ClashBlockText = Schema.Struct({
  path: Schema.String,
  index: Schema.Int,
  a: BlockText,
  b: BlockText,
  /** `null`: git gave no base section. */
  base: Schema.NullOr(BlockText),
})
export type ClashBlockText = typeof ClashBlockText.Type

/** Whether a file of a collision raises the chip: a block that is not only additions, or no block. */
export const isRealClash = (file: ClashFile): boolean =>
  file.blocks.length === 0 || file.blocks.some((block) => !block.bothAdded)

/** A collision `session` is on a side of, and which. */
export interface SessionClash {
  readonly collision: Collision
  readonly side: "a" | "b"
}

/** The collisions `session` is on a side of. */
export const collisionsOf = (state: RadarState, session: string): ReadonlyArray<SessionClash> =>
  state.collisions.flatMap(
    (collision): ReadonlyArray<SessionClash> =>
      collision.a.sessions.includes(session)
        ? [{ collision, side: "a" }]
        : collision.b.sessions.includes(session)
          ? [{ collision, side: "b" }]
          : [],
  )
