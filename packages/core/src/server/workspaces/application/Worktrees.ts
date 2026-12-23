import {
  isLiteral,
  type Prepared,
  Refused,
  WorkspacesMessages,
  type Worktree,
  worktreeFolderOf,
  worktreePathFor,
} from "@daive/sdk/contracts"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  Schedule,
  Semaphore,
  Stream,
} from "effect"
import { Confinement } from "../../platform/index.ts"
import type { ListedWorktree } from "../domain/porcelain.ts"
import { changedCopiesOf, preparingFrom } from "../domain/recipe.ts"
import { removalIssues, removalRefusals, removesBranch } from "../domain/removal.ts"
import type { WorkspaceRecord } from "../domain/workspacesFile.ts"
import { isBelow, isBranchName } from "../domain/worktreePolicy.ts"
import { portsOf } from "../domain/worktreePorts.ts"
import { BusyCheckouts } from "../ports/BusyCheckouts.ts"
import { GitRunner } from "../ports/GitRunner.ts"
import { PortProbe } from "../ports/PortProbe.ts"
import { GIT_POLL, GitReads } from "./GitReads.ts"
import { refused } from "./refusals.ts"
import { WorkspaceRecords } from "./WorkspaceRecords.ts"

/** Long git commands: a fetch, a checkout of a large tree, a removal of `node_modules`. */
const LONG = "5 minutes"
/** Worktrees of one workspace read at once. */
const AT_ONCE = 4
/** `name`, then `name-2` … `name-20`: then Daive gives up finding a free folder. */
const FOLDER_TRIES = 20

/** A new isolated worktree: its name (the folder), its branch, and where it starts. */
export interface IsolatedInput {
  readonly name: string
  readonly branch: string
  /** `null`: the workspace's default branch. */
  readonly base: string | null
}

/** The worktree to remove: its folder, and its branch (`null`: detached), both must match. */
export interface RemovalTarget {
  readonly path: string
  readonly branch: string | null
}

/** How a worktree is removed. */
export interface RemovalOptions {
  /** The person asked for it, knowing what is lost. */
  readonly force?: boolean
  /** The session being closed with it: the one session that may still be held there. */
  readonly closing?: string
}

/**
 * The worktrees of a workspace. `create` and `checkoutBranch` are internal:
 * only `Workspaces.place` calls them (one way to create a worktree). `remove` refuses while a
 * session works or is held in the folder (`BusyCheckouts`) or, unless forced, when work would be
 * lost.
 * `prune` forgets the worktrees whose folder is gone (`git worktree prune`).
 */
export class Worktrees extends Context.Service<
  Worktrees,
  {
    readonly list: (workspace: string) => Effect.Effect<ReadonlyArray<Worktree>, Refused>
    /** Read again every 5 s while watched, and when a worktree is made or removed. */
    readonly changes: (workspace: string) => Stream.Stream<ReadonlyArray<Worktree>, Refused>
    /** A new worktree on `branch`, or the one that has it already. */
    readonly create: (workspace: string, input: IsolatedInput) => Effect.Effect<Worktree, Refused>
    /**
     * Fetch, refuse a diverged branch, reuse a worktree that has it. With `ref`, that ref of the
     * remote is what is fetched, and the local branch follows none of its branches. `run` is the run it is placed
     * for, which does not keep its own worktree from being brought up to date.
     */
    readonly checkoutBranch: (
      workspace: string,
      from: { readonly branch: string; readonly ref?: string },
      run: string | null,
    ) => Effect.Effect<Worktree, Refused>
    readonly remove: (
      workspace: string,
      target: RemovalTarget,
      options?: RemovalOptions,
    ) => Effect.Effect<void, Refused>
    /** How many worktrees git forgot. */
    readonly prune: (workspace: string) => Effect.Effect<number, Refused>
  }
>()("@daive/core/server/workspaces/Worktrees") {
  static readonly layer = Layer.effect(
    Worktrees,
    Effect.gen(function* () {
      const records = yield* WorkspaceRecords
      const reads = yield* GitReads
      const git = yield* GitRunner
      const busy = yield* BusyCheckouts
      const probe = yield* PortProbe
      const confinement = yield* Confinement
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path

      /**
       * One change of a workspace's worktrees at a time: git writes its `.git/config` and its
       * worktree list under a lock file, and a second `git worktree add` meanwhile fails (several
       * sessions placed on branches of one repository at once). It also keeps `create`'s look at
       * the worktrees true until it adds one.
       */
      const locks = new Map<string, Semaphore.Semaphore>()
      const serial =
        (id: string) =>
        <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => {
          const known = locks.get(id)
          const lock = known ?? Semaphore.makeUnsafe(1)
          if (known === undefined) locks.set(id, lock)
          return lock.withPermits(1)(effect)
        }

      /** `target` with its symlinks resolved, or as it is when it does not exist. */
      const resolved = (target: string) =>
        fs.realPath(target).pipe(Effect.orElseSucceed(() => target))

      const gitFailed = (error: { readonly message: Refused["message"] }) =>
        refused(WorkspacesMessages.text("gitFailed", { reason: error.message }))

      /** The record of `id`, refused unless its folder is there and is a repository. */
      const repository = (id: string) =>
        Effect.gen(function* () {
          const record = yield* records.get(id)
          const there = yield* fs.exists(record.path).pipe(Effect.orElseSucceed(() => false))
          if (!there) {
            return yield* refused(
              WorkspacesMessages.text("unavailable", { name: record.name, path: record.path }),
            )
          }
          const facts = yield* reads.facts(record.path)
          if (!facts.repository) {
            return yield* refused(WorkspacesMessages.text("notGit", { name: record.name }))
          }
          return { record, defaultBranch: facts.defaultBranch }
        })

      /** The workspace as `worktreePathFor` needs it. */
      const asWorkspace = (record: WorkspaceRecord) => ({
        id: record.id,
        name: record.name,
        path: record.path,
        kind: "git" as const,
        remote: null,
        defaultBranch: null,
        available: true,
        worktrees: record.worktrees,
        addedAt: record.addedAt,
      })

      /** The worktrees root of a workspace, resolved. */
      const rootOf = (record: WorkspaceRecord) =>
        resolved(path.dirname(worktreePathFor(asWorkspace(record), "x")))

      const isOwned = (record: WorkspaceRecord, listed: ListedWorktree) =>
        record.owned.some((owned) => owned.path === listed.path)

      /** The other worktrees git lists (not the workspace's own folder, not bare). */
      const othersOf = (record: WorkspaceRecord, listed: ReadonlyArray<ListedWorktree>) =>
        Effect.map(resolved(record.path), (ownPath) =>
          listed.filter(
            (entry) => !entry.bare && entry.path !== ownPath && entry.path !== record.path,
          ),
        )

      const rowOf = (
        record: WorkspaceRecord,
        defaultBranch: string | null,
        entry: ListedWorktree,
      ): Effect.Effect<Worktree> =>
        Effect.gen(function* () {
          const distance =
            entry.branch !== null && defaultBranch !== null && !entry.prunable
              ? yield* reads.distance(
                  record.path,
                  `refs/heads/${defaultBranch}`,
                  `refs/heads/${entry.branch}`,
                )
              : null
          const prepared = record.owned.find((owned) => owned.path === entry.path)?.prepared ?? null
          const ports = entry.prunable ? null : (prepared?.ports ?? null)
          return {
            workspace: record.id,
            path: entry.path,
            branch: entry.branch,
            owned: isOwned(record, entry),
            locked: entry.locked,
            prunable: entry.prunable,
            ahead: distance?.ahead ?? null,
            behind: distance?.behind ?? null,
            dirty: entry.prunable ? null : yield* reads.changedCount(entry.path),
            prepared,
            answering: ports === null ? [] : yield* probe.answering(portsOf(ports)),
          }
        })

      const list = Effect.fn("workspaces.Worktrees.list")((id: string) =>
        Effect.gen(function* () {
          const { record, defaultBranch } = yield* repository(id)
          const others = yield* othersOf(record, yield* reads.worktrees(record.path))
          return yield* Effect.forEach(others, (entry) => rowOf(record, defaultBranch, entry), {
            concurrency: AT_ONCE,
          })
        }),
      )

      /** The row of the worktree at `folder`, once git lists it. */
      const rowAt = (id: string, folder: string) =>
        Effect.gen(function* () {
          const { record, defaultBranch } = yield* repository(id)
          const listed = yield* reads.worktrees(record.path)
          const entry = listed.find((it) => it.path === folder)
          if (entry === undefined) {
            return yield* refused(WorkspacesMessages.text("worktreeMissing", { branch: folder }))
          }
          return yield* rowOf(record, defaultBranch, entry)
        })

      /** A folder for a new worktree named `name` that does not exist yet. */
      const freeFolder = (record: WorkspaceRecord, name: string) =>
        Effect.gen(function* () {
          const first = worktreePathFor(asWorkspace(record), name)
          for (let n = 1; n <= FOLDER_TRIES; n++) {
            const candidate = n === 1 ? first : `${first}-${n}`
            const taken = yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => true))
            if (!taken) return candidate
          }
          return yield* refused(
            WorkspacesMessages.text("noFolderLeft", { folder: worktreeFolderOf(name) }),
          )
        })

      /**
       * The root of the worktrees, made, and kept out of the main checkout's status when it lies in
       * the repository (`.git/info/exclude`, local to this clone): a worktree is no untracked file.
       */
      const prepareRoot = (record: WorkspaceRecord, folder: string) =>
        Effect.gen(function* () {
          const root = path.dirname(folder)
          yield* fs
            .makeDirectory(root, { recursive: true })
            .pipe(Effect.mapError(() => refused(WorkspacesMessages.text("unreadable"))))
          const ownPath = yield* resolved(record.path)
          const realRoot = yield* resolved(root)
          if (!isBelow(ownPath, realRoot)) return
          const common = yield* git
            .run(record.path, ["rev-parse", "--path-format=absolute", "--git-common-dir"])
            .pipe(Effect.option)
          if (common._tag === "None") return
          const exclude = path.join(common.value.stdout.trim(), "info", "exclude")
          const line = `/${path.relative(ownPath, realRoot)}/`
          const text = yield* fs.readFileString(exclude).pipe(Effect.orElseSucceed(() => ""))
          if (text.split("\n").includes(line)) return
          yield* fs.makeDirectory(path.dirname(exclude), { recursive: true }).pipe(Effect.ignore)
          yield* fs
            .writeFileString(
              exclude,
              `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}${line}\n`,
            )
            .pipe(Effect.ignore)
        })

      /**
       * Keeps that Daive created the worktree at `folder`, so that it may offer to remove it, and
       * whether it made `branch` too, so that only such a branch goes with the worktree, and from the
       * default branch, so that what it holds is mine. Its preparation starts there (`preparing`).
       */
      const own = (
        id: string,
        folder: string,
        branch: { readonly name: string; readonly created: boolean; readonly fromDefault: boolean },
      ) =>
        Effect.gen(function* () {
          const at = yield* Clock.currentTimeMillis
          yield* records.change((current) =>
            Effect.succeed([
              undefined,
              current.map((record) =>
                record.id === id
                  ? {
                      ...record,
                      owned: [
                        ...record.owned.filter((owned) => owned.path !== folder),
                        {
                          path: folder,
                          branch: branch.name,
                          createdBranch: branch.created,
                          ...(branch.fromDefault ? { fromDefault: true } : {}),
                          at,
                          prepared: preparingFrom(at),
                        },
                      ],
                    }
                  : record,
              ),
            ] as const),
          )
          yield* records.touch
        })

      /** `git worktree prune` when a worktree whose folder is gone still holds `branch`. */
      const pruneIfGone = (
        record: WorkspaceRecord,
        listed: ReadonlyArray<ListedWorktree>,
        branch: string,
      ) =>
        listed.some((entry) => entry.branch === branch && entry.prunable)
          ? git.run(record.path, ["worktree", "prune"]).pipe(Effect.ignore)
          : Effect.void

      /** Adds the worktree with `args` at `folder`, records it, gives its row. */
      const add = (
        id: string,
        record: WorkspaceRecord,
        folder: string,
        branch: { readonly name: string; readonly created: boolean; readonly fromDefault: boolean },
        args: ReadonlyArray<string>,
      ) =>
        Effect.gen(function* () {
          yield* confinement.check(folder)
          yield* prepareRoot(record, folder)
          yield* git
            .run(record.path, ["worktree", "add", "--quiet", ...args], { timeout: LONG })
            .pipe(Effect.mapError(gitFailed))
          const real = yield* resolved(folder)
          yield* own(id, real, branch)
          return yield* rowAt(id, real)
        })

      const create = Effect.fn("workspaces.Worktrees.create")((id: string, input: IsolatedInput) =>
        Effect.gen(function* () {
          const { record, defaultBranch } = yield* repository(id)
          const branch = input.branch
          if (!isBranchName(branch)) {
            return yield* refused(WorkspacesMessages.text("branchInvalid", { branch }))
          }
          const listed = yield* reads.worktrees(record.path)
          const ownPath = yield* resolved(record.path)
          const holder = listed.find((entry) => entry.branch === branch && !entry.prunable)
          if (holder !== undefined) {
            if (holder.path === ownPath || holder === listed[0]) {
              return yield* refused(WorkspacesMessages.text("branchInMain", { branch }))
            }
            // Reused: a worktree of that branch exists.
            return yield* rowOf(record, defaultBranch, holder)
          }
          yield* pruneIfGone(record, listed, branch)
          const folder = yield* freeFolder(record, input.name)
          if (yield* reads.exists(record.path, `refs/heads/${branch}`)) {
            return yield* add(
              id,
              record,
              folder,
              { name: branch, created: false, fromDefault: false },
              ["--end-of-options", folder, branch],
            )
          }
          const start = input.base ?? defaultBranch
          if (start === null) return yield* refused(WorkspacesMessages.text("noDefaultBranch"))
          if (!(yield* reads.exists(record.path, start))) {
            return yield* refused(WorkspacesMessages.text("baseMissing", { base: start }))
          }
          // Made from the default branch: nothing in it came from someone else's branch.
          const fromDefault = defaultBranch !== null && start === defaultBranch
          return yield* add(id, record, folder, { name: branch, created: true, fromDefault }, [
            "--no-track",
            "-b",
            branch,
            "--end-of-options",
            folder,
            start,
          ])
        }).pipe(serial(id)),
      )

      const checkoutBranch = Effect.fn("workspaces.Worktrees.checkoutBranch")(
        (
          id: string,
          { branch, ref }: { readonly branch: string; readonly ref?: string },
          run: string | null,
        ) =>
          Effect.gen(function* () {
            const { record, defaultBranch } = yield* repository(id)
            const source = ref ?? `refs/heads/${branch}`
            const wrong = [branch, source].find((name) => !isBranchName(name))
            if (wrong !== undefined) {
              return yield* refused(WorkspacesMessages.text("branchInvalid", { branch: wrong }))
            }
            const facts = yield* reads.facts(record.path)
            if (facts.remote === null) return yield* refused(WorkspacesMessages.text("noRemote"))
            const remoteRef = `refs/remotes/origin/${branch}`
            yield* git
              .run(
                record.path,
                ["fetch", "--quiet", "--no-tags", "origin", `+${source}:${remoteRef}`],
                { timeout: LONG },
              )
              .pipe(
                Effect.mapError((error) =>
                  isLiteral(error.message) &&
                  error.message.literal.includes("couldn't find remote ref")
                    ? refused(WorkspacesMessages.text("remoteBranchMissing", { branch }))
                    : refused(
                        WorkspacesMessages.text("fetchFailed", { branch, reason: error.message }),
                      ),
                ),
              )
            const local = `refs/heads/${branch}`
            const hasLocal = yield* reads.exists(record.path, local)
            const distance = hasLocal ? yield* reads.distance(record.path, remoteRef, local) : null
            if (distance !== null && distance.ahead > 0 && distance.behind > 0) {
              return yield* refused(
                WorkspacesMessages.text("diverged", {
                  branch,
                  ahead: distance.ahead,
                  behind: distance.behind,
                }),
              )
            }
            const listed = yield* reads.worktrees(record.path)
            const ownPath = yield* resolved(record.path)
            const holder = listed.find((entry) => entry.branch === branch && !entry.prunable)
            if (holder !== undefined) {
              if (holder.path === ownPath || holder === listed[0]) {
                return yield* refused(WorkspacesMessages.text("branchInMain", { branch }))
              }
              // Brought up to date when only behind and nobody works in it; else left as it is.
              if (
                distance !== null &&
                distance.behind > 0 &&
                !(yield* busy.busy(holder.path, run))
              ) {
                yield* git
                  .run(holder.path, ["merge", "--ff-only", "--quiet", remoteRef], { timeout: LONG })
                  .pipe(
                    Effect.catch((error) =>
                      Effect.logWarning(
                        `The worktree ${holder.path} was not fast-forwarded`,
                        error,
                      ),
                    ),
                  )
              }
              return yield* rowOf(record, defaultBranch, holder)
            }
            yield* pruneIfGone(record, listed, branch)
            const folder = yield* freeFolder(record, branch)
            // A local branch with unpushed commits, or one git could not compare with origin's, is
            // kept as it is; otherwise the branch is set to origin's.
            const keepsLocal = hasLocal && (distance === null || distance.ahead > 0)
            return yield* add(
              id,
              record,
              folder,
              { name: branch, created: !hasLocal, fromDefault: false },
              keepsLocal
                ? ["--end-of-options", folder, branch]
                : [
                    // A ref that is no branch there is only read: nothing to push to.
                    ref === undefined ? "--track" : "--no-track",
                    hasLocal ? "-B" : "-b",
                    branch,
                    "--end-of-options",
                    folder,
                    remoteRef,
                  ],
            )
          }).pipe(serial(id)),
      )

      /** Keeps in the records of `id` only the worktrees Daive created whose folder `keep`s. */
      const forget = (id: string, keep: (path: string) => boolean) =>
        Effect.gen(function* () {
          yield* records.change((current) =>
            Effect.succeed([
              undefined,
              current.map((it) =>
                it.id === id ? { ...it, owned: it.owned.filter((owned) => keep(owned.path)) } : it,
              ),
            ] as const),
          )
          yield* records.touch
        })

      /** The copies Daive made in the worktree at `folder` that changed since (a `stat` each). */
      const changedCopiesIn = (folder: string, prepared: Prepared | undefined) =>
        Effect.gen(function* () {
          if (prepared === undefined || prepared.copied.length === 0) return []
          const now = new Map<string, { readonly size: number; readonly mtimeMs: number }>()
          for (const copy of prepared.copied) {
            const info = yield* fs.stat(path.join(folder, copy.path)).pipe(Effect.option)
            if (info._tag === "Some") {
              now.set(copy.path, {
                size: Number(info.value.size),
                mtimeMs: info.value.mtime._tag === "Some" ? info.value.mtime.value.getTime() : 0,
              })
            }
          }
          return changedCopiesOf(prepared.copied, (file) => now.get(file) ?? null)
        })

      const remove = Effect.fn("workspaces.Worktrees.remove")(
        (id: string, target: RemovalTarget, options: RemovalOptions = {}) =>
          Effect.gen(function* () {
            const force = options.force === true
            const { record } = yield* repository(id)
            const listed = yield* reads.worktrees(record.path)
            const real = yield* resolved(target.path)
            const entry = listed.find((it) => it.path === real || it.path === target.path)
            if (entry === undefined || entry.branch !== target.branch) {
              return yield* refused(WorkspacesMessages.text("removal.notFound"))
            }
            const ownPath = yield* resolved(record.path)
            const main = entry === listed[0] || entry.path === ownPath
            const readable = !(main || entry.prunable)
            const owned = record.owned.find((it) => it.path === entry.path)
            const facts = {
              main,
              owned: owned !== undefined,
              createdBranch:
                owned?.createdBranch === true &&
                entry.branch !== null &&
                owned.branch === entry.branch,
              underRoot: isBelow(yield* rootOf(record), entry.path),
              locked: entry.locked,
              prunable: entry.prunable,
              busy: yield* Effect.map(
                Effect.forEach([entry.path, target.path], (folder) =>
                  Effect.zipWith(
                    busy.busy(folder),
                    busy.held(folder, options.closing ?? null),
                    (working, held) => working || held,
                  ),
                ),
                (found) => found.some(Boolean),
              ),
              changed: readable ? yield* reads.changedCount(entry.path) : 0,
              // Detached: the commits only its HEAD names, which go with the worktree's own HEAD log.
              unique: !readable
                ? 0
                : entry.branch !== null
                  ? yield* reads.uniqueCommits(record.path, entry.branch)
                  : yield* reads.uniqueCommits(entry.path, null),
              changedCopies: readable ? yield* changedCopiesIn(entry.path, owned?.prepared) : [],
            }
            const reasons = removalRefusals(facts, { force })
            const [first] = reasons
            if (first !== undefined) {
              return yield* new Refused({ message: first, issues: removalIssues(reasons) })
            }
            // Unforced, no `--force`: git itself refuses a worktree with changes, a second guard.
            // Forced: twice for a locked one, as git asks.
            const forcing = !force
              ? []
              : entry.locked !== null
                ? ["--force", "--force"]
                : ["--force"]
            yield* git
              .run(
                record.path,
                ["worktree", "remove", ...forcing, "--end-of-options", entry.path],
                {
                  timeout: LONG,
                },
              )
              .pipe(
                Effect.mapError((error) =>
                  refused(WorkspacesMessages.text("removal.failed", { reason: error.message })),
                ),
              )
            // Daive made the branch and its commits all live elsewhere: it goes too. Else it stays.
            if (entry.branch !== null && removesBranch(facts)) {
              const branch = entry.branch
              yield* git
                .run(record.path, ["branch", "-D", "--end-of-options", branch])
                .pipe(
                  Effect.catch((error) =>
                    Effect.logWarning(`The branch ${branch} was kept`, error),
                  ),
                )
            }
            yield* forget(id, (path) => path !== entry.path)
          }).pipe(serial(id)),
      )

      const prune = Effect.fn("workspaces.Worktrees.prune")((id: string) =>
        Effect.gen(function* () {
          const { record } = yield* repository(id)
          const before = yield* reads.worktrees(record.path)
          yield* git
            .run(record.path, ["worktree", "prune"])
            .pipe(
              Effect.mapError((error) =>
                refused(WorkspacesMessages.text("pruneFailed", { reason: error.message })),
              ),
            )
          const after = yield* reads.worktrees(record.path)
          yield* forget(id, (path) => after.some((entry) => entry.path === path))
          return Math.max(0, before.length - after.length)
        }).pipe(serial(id)),
      )

      return Worktrees.of({
        list,
        changes: (id) =>
          Stream.merge(
            Stream.fromEffectSchedule(Effect.void, Schedule.spaced(GIT_POLL)),
            Stream.map(records.touched, () => undefined),
          ).pipe(
            Stream.mapEffect(() => list(id)),
            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          ),
        create,
        checkoutBranch,
        remove,
        prune,
      })
    }),
  )
}
