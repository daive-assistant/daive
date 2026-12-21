import {
  type CheckoutDiff,
  type GitStatus,
  Refused,
  type RunChanges,
  remotePathOf,
  WorkspacesMessages,
} from "@daive/sdk/contracts"
import { Context, Effect, Layer, Option, Schedule, Stream } from "effect"
import { isBinaryPatch, parseNumstat } from "../domain/numstat.ts"
import {
  type ListedWorktree,
  parseLeftRight,
  parseStatus,
  parseWorktrees,
} from "../domain/porcelain.ts"
import { type IgnoredEntry, parseIgnored } from "../domain/recipe.ts"
import { GitRunner } from "../ports/GitRunner.ts"

/** Bounds of a diff read. */
export interface DiffOptions {
  /** Default 1 MiB (256 KiB a file); beyond, patches are `null` and `truncated` says so. */
  readonly maxBytes?: number
}

/** At most this many bytes of patches in one diff, and of one file's. */
const DIFF_BYTES = 1024 * 1024
const DIFF_FILE_BYTES = 256 * 1024
/** At most this many files in one diff. */
const DIFF_FILES_AT_MOST = 300

/** Added and removed lines of a patch, for a file `--numstat` does not cover (untracked). */
const countLines = (patch: string) => {
  let additions = 0
  let deletions = 0
  for (const line of patch.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue
    if (line.startsWith("+")) additions++
    else if (line.startsWith("-")) deletions++
  }
  return { additions, deletions }
}

/** How often a watched checkout is read again. */
export const GIT_POLL = "5 seconds"

/** What git says of a folder that is a workspace (never stored). */
export interface FolderFacts {
  /** It is inside a git work tree. */
  readonly repository: boolean
  readonly remote: string | null
  readonly defaultBranch: string | null
}

/**
 * What git says of a checkout, never stored, read through the hardened
 * `GitRunner`. Reads never fetch and never write.
 */
export class GitReads extends Context.Service<
  GitReads,
  {
    readonly status: (path: string) => Effect.Effect<GitStatus, Refused>
    /** Polled every 5 s while watched; emits when it changes. */
    readonly watchStatus: (path: string) => Stream.Stream<GitStatus, Refused>
    /** The changed and untracked files of the checkout at `path` against HEAD, with their patches. Bounded, truncation flagged. */
    readonly diff: (path: string, options: DiffOptions) => Effect.Effect<CheckoutDiff, Refused>
    /** "team/api", from the URL of `origin`. */
    readonly remotePath: (path: string) => Effect.Effect<Option.Option<string>>
    /** Whether it is a repository, its `origin` and its default branch. Never fails. */
    readonly facts: (path: string) => Effect.Effect<FolderFacts>
    /** `git worktree list`, the main checkout first. */
    readonly worktrees: (path: string) => Effect.Effect<ReadonlyArray<ListedWorktree>, Refused>
    /** How far `branch` is from `base`; `null` when git cannot tell. */
    readonly distance: (
      path: string,
      base: string,
      branch: string,
    ) => Effect.Effect<{ readonly ahead: number; readonly behind: number } | null>
    /** Changed and untracked files of the checkout at `path`; `null` when unreadable. */
    readonly changedCount: (path: string) => Effect.Effect<number | null>
    /**
     * Commits of `branch` that no other branch, remote branch or tag holds; `null` when unknown.
     * `branch: null`: those of the HEAD of the checkout at `path` (a detached worktree), which only
     * that checkout's HEAD names.
     */
    readonly uniqueCommits: (path: string, branch: string | null) => Effect.Effect<number | null>
    /** Whether `ref` (`refs/heads/x`, `origin/x`, a commit) names a commit. */
    readonly exists: (path: string, ref: string) => Effect.Effect<boolean>
    /**
     * What git ignores in the checkout at `path` and does not track, a folder as one entry; at most
     * 5,000 (`truncated` beyond).
     */
    readonly ignored: (path: string) => Effect.Effect<
      {
        readonly entries: ReadonlyArray<IgnoredEntry>
        readonly truncated: boolean
      },
      Refused
    >
    /** Of `paths` (relative to the checkout at `path`), those its branch ignores. */
    readonly ignoredOf: (
      path: string,
      paths: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlySet<string>, Refused>
    /** The git folder of the checkout at `path` (`.git/worktrees/<name>` for a worktree). */
    readonly gitDir: (path: string) => Effect.Effect<string | null>
    /**
     * The top of the checkout `path` is in (`rev-parse --show-toplevel`), where git's paths start
     * from even when `path` is a sub-folder of it; `null` when `path` is in no git work tree.
     */
    readonly root: (path: string) => Effect.Effect<string | null>
    /** The commit HEAD of the checkout at `path` names; `null` when git cannot tell. */
    readonly head: (path: string) => Effect.Effect<string | null>
    /**
     * What changed in the checkout at `path` since the commit `base`, committed or not, by anyone:
     * files (the new ones included), new files, added and removed lines of the tracked ones.
     * Numbers, never a patch; `null` when git cannot tell.
     */
    readonly changedSince: (path: string, base: string) => Effect.Effect<RunChanges | null>
    /**
     * Whether the file `file` of the checkout at `path` differs from its version on the local branch
     * `branch` (`git diff --quiet`); `null` when git could not tell.
     */
    readonly differsFrom: (
      path: string,
      branch: string,
      file: string,
    ) => Effect.Effect<boolean | null>
  }
>()("@daive/core/server/workspaces/GitReads") {
  static readonly layer = Layer.effect(
    GitReads,
    Effect.gen(function* () {
      const git = yield* GitRunner

      const unreadable = (reason: Refused["message"]) =>
        new Refused({ message: WorkspacesMessages.text("gitUnreadable", { reason }) })

      const status = Effect.fn("workspaces.GitReads.status")((path: string) =>
        git
          .run(path, ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=normal"])
          .pipe(
            Effect.map((output) => parseStatus(output.stdout, output.truncated)),
            Effect.mapError((error) => unreadable(error.message)),
          ),
      )

      /** The first line of `args`' output, `null` when git fails or says nothing. */
      const line = (path: string, args: ReadonlyArray<string>) =>
        git.run(path, args, { okExitCodes: [0, 1] }).pipe(
          Effect.map((output) =>
            output.exitCode === 0 ? (output.stdout.split("\n")[0]?.trim() ?? "") || null : null,
          ),
          Effect.orElseSucceed(() => null),
        )

      const exists = Effect.fn("workspaces.GitReads.exists")((path: string, ref: string) =>
        Effect.map(
          line(path, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]),
          (found) => found !== null,
        ),
      )

      const facts = Effect.fn("workspaces.GitReads.facts")(
        (path: string): Effect.Effect<FolderFacts> =>
          Effect.gen(function* () {
            const inside = yield* line(path, ["rev-parse", "--is-inside-work-tree"])
            if (inside !== "true") return { repository: false, remote: null, defaultBranch: null }
            const remote = yield* line(path, ["config", "--get", "remote.origin.url"])
            const originHead = yield* line(path, [
              "symbolic-ref",
              "--quiet",
              "--short",
              "refs/remotes/origin/HEAD",
            ])
            const local = originHead?.replace(/^origin\//, "") ?? null
            const fromOrigin =
              local !== null && (yield* exists(path, `refs/heads/${local}`)) ? local : null
            const defaultBranch =
              fromOrigin ?? (yield* line(path, ["symbolic-ref", "--quiet", "--short", "HEAD"]))
            return { repository: true, remote, defaultBranch }
          }),
      )

      /** `git diff` with nothing of the repository's own diff or text drivers. */
      const DIFF_ARGS = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames"]

      const diffOf = (path: string, options: DiffOptions): Effect.Effect<CheckoutDiff, Refused> =>
        Effect.gen(function* () {
          let budget = options.maxBytes ?? DIFF_BYTES
          const listed = yield* git
            .run(path, ["status", "--porcelain=v2", "-z", "--untracked-files=all"])
            .pipe(Effect.mapError((error) => unreadable(error.message)))
          const status = parseStatus(listed.stdout, listed.truncated, DIFF_FILES_AT_MOST)
          const hasHead = yield* exists(path, "HEAD")
          const against = hasHead ? ["HEAD"] : ["--cached"]
          const counted = yield* git
            .run(path, ["diff", ...against, "--numstat", "-z", ...DIFF_ARGS])
            .pipe(Effect.orElseSucceed(() => ({ stdout: "", exitCode: 0, truncated: false })))
          const counts = parseNumstat(counted.stdout)
          let truncated = status.truncated
          const files = []
          for (const file of status.files) {
            const untracked = file.code === "??"
            const cap = Math.min(DIFF_FILE_BYTES, budget)
            const read =
              cap <= 0
                ? null
                : yield* git
                    .run(
                      path,
                      untracked
                        ? ["diff", "--no-index", ...DIFF_ARGS, "--", "/dev/null", file.path]
                        : ["diff", ...against, ...DIFF_ARGS, "--", file.path],
                      { maxBytes: cap, okExitCodes: [0, 1] },
                    )
                    .pipe(Effect.option, Effect.map(Option.getOrNull))
            const cut = read === null || read.truncated
            const patch = cut || read === null ? null : read.stdout
            budget -= read?.stdout.length ?? 0
            const binary = patch !== null && isBinaryPatch(patch)
            const known = counts.get(file.path)
            const lines =
              known !== undefined ? known : patch === null || binary ? null : countLines(patch)
            truncated ||= cut
            files.push({
              path: file.path,
              status: file.code,
              additions: lines?.additions ?? 0,
              deletions: lines?.deletions ?? 0,
              patch: binary ? null : patch,
              truncated: cut,
            })
          }
          return { files, truncated }
        })

      return GitReads.of({
        status,
        watchStatus: (path) =>
          Stream.fromEffectSchedule(status(path), Schedule.spaced(GIT_POLL)).pipe(
            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          ),
        diff: Effect.fn("workspaces.GitReads.diff")((path, options) => diffOf(path, options)),
        remotePath: Effect.fn("workspaces.GitReads.remotePath")((path) =>
          Effect.map(line(path, ["config", "--get", "remote.origin.url"]), (remote) =>
            Option.fromNullishOr(remote === null ? null : remotePathOf(remote)?.path),
          ),
        ),
        facts,
        worktrees: Effect.fn("workspaces.GitReads.worktrees")((path) =>
          git.run(path, ["worktree", "list", "--porcelain", "-z"]).pipe(
            Effect.map((output) => parseWorktrees(output.stdout, output.truncated)),
            Effect.mapError((error) => unreadable(error.message)),
          ),
        ),
        distance: Effect.fn("workspaces.GitReads.distance")((path, base, branch) =>
          git
            .run(path, [
              "rev-list",
              "--left-right",
              "--count",
              "--end-of-options",
              `${base}...${branch}`,
            ])
            .pipe(
              Effect.map((output) => parseLeftRight(output.stdout)),
              Effect.orElseSucceed(() => null),
            ),
        ),
        changedCount: Effect.fn("workspaces.GitReads.changedCount")((path) =>
          git.run(path, ["status", "--porcelain=v2", "-z", "--untracked-files=all"]).pipe(
            Effect.map((output) => {
              const parsed = parseStatus(output.stdout, output.truncated, Number.MAX_SAFE_INTEGER)
              return output.truncated ? null : parsed.files.length
            }),
            Effect.orElseSucceed(() => null),
          ),
        ),
        uniqueCommits: Effect.fn("workspaces.GitReads.uniqueCommits")((path, branch) =>
          git
            .run(
              path,
              branch === null
                ? ["rev-list", "--count", "HEAD", "--not", "--branches", "--remotes", "--tags"]
                : [
                    "rev-list",
                    "--count",
                    `refs/heads/${branch}`,
                    "--not",
                    `--exclude=${branch}`,
                    "--branches",
                    "--remotes",
                    "--tags",
                  ],
            )
            .pipe(
              Effect.map((output) => {
                const count = Number(output.stdout.trim())
                return Number.isInteger(count) ? count : null
              }),
              Effect.orElseSucceed(() => null),
            ),
        ),
        exists,
        ignored: Effect.fn("workspaces.GitReads.ignored")((path) =>
          git
            .run(path, [
              "ls-files",
              "-z",
              "--others",
              "--ignored",
              "--exclude-standard",
              "--directory",
            ])
            .pipe(
              Effect.map((output) => {
                const parsed = parseIgnored(output.stdout)
                return { entries: parsed.entries, truncated: parsed.truncated || output.truncated }
              }),
              Effect.mapError((error) => unreadable(error.message)),
            ),
        ),
        ignoredOf: Effect.fn("workspaces.GitReads.ignoredOf")((path, paths) =>
          paths.length === 0
            ? Effect.succeed(new Set<string>())
            : git
                // 1: none of them is ignored. `-z` needs `--stdin`, and git's stdin is closed: a name
                // git quotes (a newline, a quote) reads as not ignored, and is left out.
                .run(path, ["check-ignore", "--", ...paths.map((it) => `./${it}`)], {
                  okExitCodes: [0, 1],
                  literalPathspecs: false,
                })
                .pipe(
                  Effect.map(
                    (output) =>
                      new Set(
                        output.stdout
                          .split("\n")
                          .filter((it) => it.startsWith("./"))
                          .map((it) => it.slice(2)),
                      ),
                  ),
                  Effect.mapError((error) => unreadable(error.message)),
                ),
        ),
        gitDir: Effect.fn("workspaces.GitReads.gitDir")((path) =>
          line(path, ["rev-parse", "--path-format=absolute", "--git-dir"]),
        ),
        root: Effect.fn("workspaces.GitReads.root")((path) =>
          line(path, ["rev-parse", "--show-toplevel"]),
        ),
        head: Effect.fn("workspaces.GitReads.head")((path) =>
          line(path, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]),
        ),
        changedSince: Effect.fn("workspaces.GitReads.changedSince")((path, base) =>
          Effect.gen(function* () {
            if (!/^[0-9a-f]{4,64}$/i.test(base)) return null
            const counted = yield* git.run(path, [
              "diff",
              base,
              "--numstat",
              "-z",
              ...DIFF_ARGS,
              "--",
            ])
            const untracked = yield* git.run(path, [
              "ls-files",
              "--others",
              "--exclude-standard",
              "-z",
            ])
            if (counted.truncated || untracked.truncated) return null
            const counts = parseNumstat(counted.stdout)
            let additions = 0
            let deletions = 0
            for (const lines of counts.values()) {
              additions += lines?.additions ?? 0
              deletions += lines?.deletions ?? 0
            }
            const added = untracked.stdout.split("\0").filter((one) => one !== "").length
            return { files: counts.size + added, untracked: added, additions, deletions }
          }).pipe(Effect.orElseSucceed(() => null)),
        ),
        differsFrom: Effect.fn("workspaces.GitReads.differsFrom")((path, branch, file) =>
          git
            .run(
              path,
              [
                "diff",
                "--quiet",
                "--no-ext-diff",
                "--no-textconv",
                `refs/heads/${branch}`,
                "--",
                file,
              ],
              { okExitCodes: [0, 1] },
            )
            .pipe(
              Effect.map((output) => output.exitCode === 1),
              Effect.orElseSucceed(() => null),
            ),
        ),
      })
    }),
  )
}
