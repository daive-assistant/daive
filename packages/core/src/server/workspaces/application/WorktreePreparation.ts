import {
  type Behind,
  DEFAULT_WORKTREE_RECIPE,
  isSecretName,
  PREVIEW_GROUPS_AT_MOST,
  type Prepared,
  type RecipePreview,
  type Refused,
  type Text,
  takes,
  WorkspacesMessages,
  type WorktreeRecipe,
  worktreePathFor,
} from "@daive/sdk/contracts"
import { Cause, Clock, Context, Duration, Effect, FileSystem, Layer, Path, Semaphore } from "effect"
import { AppInfo, Home, isWithin, ShellCommands } from "../../platform/index.ts"
import {
  bounded,
  groupsOf,
  INSTALL_MARKS,
  isMine,
  LOCKFILES,
  listOf,
  nameOf,
  offered,
  type Preparation,
  type PreparedSetup,
  planRecipe,
  preparationOf,
  probeChildOf,
  secondsOf,
  setupEndOf,
  setupLineOf,
  setupNotMine,
  suggestedSetupOf,
} from "../domain/recipe.ts"
import type { OwnedWorktree } from "../domain/workspacesFile.ts"
import {
  freeSlicesOf,
  type PortSlice,
  portRangeOf,
  portsOf,
  toldOf,
  type WorktreeTold,
  worktreeEnvOf,
} from "../domain/worktreePorts.ts"
import { BusyCheckouts } from "../ports/BusyCheckouts.ts"
import { Cloner } from "../ports/Cloner.ts"
import { PortProbe } from "../ports/PortProbe.ts"
import { GitReads } from "./GitReads.ts"
import { isReservedEnvName } from "./recipeIssues.ts"
import { refused } from "./refusals.ts"
import { WorkspaceRecords } from "./WorkspaceRecords.ts"

/** Who places a checkout, and where its preparation tells what it does. */
export interface PlaceContext {
  /** Who is behind the run whose body will work there (`Grant.behind`; `nobody` for a plugin's Resume). */
  readonly behind: Behind
  readonly run: string | null
  /** A line of Daive's own in the run's log (`RunLog.note`): `false` when no room is left. */
  readonly note: (line: string) => Effect.Effect<boolean>
  /** What a command of the preparation prints, into the run's log (`RunLog.append`). */
  readonly print: (chunk: string) => Effect.Effect<void>
}

/** A placement of mine outside any run, which tells nothing: the sandbox's seeds. */
export const BY_ME: PlaceContext = {
  behind: "me",
  run: null,
  note: () => Effect.succeed(false),
  print: () => Effect.void,
}

/** Folders cloned at once, for the whole server. */
const CLONES_AT_ONCE = 2

type Skip = { readonly path: string; readonly why: Text }

/** What a process in a worktree Daive prepared gets, and what Claude is told of it. */
export interface WorktreeGiven {
  readonly env: Readonly<Record<string, string>>
  /** What its sentences tell Claude (`SESSION_MODEL_TEXTS.worktree`); `null`: nothing. */
  readonly told: WorktreeTold | null
}

const NOTHING_GIVEN: WorktreeGiven = { env: {}, told: null }

/**
 * Prepares the worktrees Daive makes: what git ignores in the main checkout and a new worktree
 * takes (`.env*`, `node_modules`) is copied (a file) or cloned (a folder, never copied in full), a
 * secret only into a worktree that is mine (my launch, or a branch Daive made from the default one).
 * The recipe's setup runs there too, by my shell (`ShellCommands`), only in a worktree that is mine:
 * what it prints goes into the run's log, and a setup that fails or stops is told, never fatal.
 * It never fails: what went wrong is in the worktree's `Prepared`, and the session opens anyway.
 */
export class WorktreePreparation extends Context.Service<
  WorktreePreparation,
  {
    /** Prepares the worktree at `path` of `workspace` when it needs it. Never fails. */
    readonly prepare: (
      workspace: string,
      path: string,
      context: PlaceContext,
    ) => Effect.Effect<void>
    /**
     * What a new worktree of `workspace` could get, read from its main checkout: what git ignores
     * there, by name, and whether the disk clones. Writes a probe file there and deletes it.
     */
    readonly preview: (workspace: string) => Effect.Effect<RecipePreview, Refused>
    /**
     * What a process in `cwd` gets when `cwd` is a worktree Daive prepared: its variables
     * (`DAIVE_PORT`, `DAIVE_PORTS`, `DAIVE_WORKTREE`, the recipe's), and what Claude is told of it.
     * Nothing elsewhere.
     */
    readonly given: (cwd: string) => Effect.Effect<WorktreeGiven>
  }
>()("@daive/core/server/workspaces/WorktreePreparation") {
  static readonly layer = Layer.effect(
    WorktreePreparation,
    Effect.gen(function* () {
      const records = yield* WorkspaceRecords
      const reads = yield* GitReads
      const cloner = yield* Cloner
      const busy = yield* BusyCheckouts
      const probe = yield* PortProbe
      const shell = yield* ShellCommands
      const home = yield* Home
      const range = portRangeOf((yield* AppInfo).mode)
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const clones = yield* Semaphore.make(CLONES_AT_ONCE)
      const locks = new Map<string, Semaphore.Semaphore>()
      const lockOf = (folder: string) => {
        const known = locks.get(folder)
        if (known !== undefined) return known
        const made = Semaphore.makeUnsafe(1)
        locks.set(folder, made)
        return made
      }

      /** Changes the `prepared` of the worktree `folder` of `id`, if Daive still owns it. */
      const write = (id: string, folder: string, f: (prepared: Prepared) => Prepared) =>
        records
          .change((current) =>
            Effect.succeed([
              undefined,
              current.map((record) =>
                record.id !== id
                  ? record
                  : {
                      ...record,
                      owned: record.owned.map(
                        (owned): OwnedWorktree =>
                          owned.path === folder && owned.prepared !== undefined
                            ? { ...owned, prepared: f(owned.prepared) }
                            : owned,
                      ),
                    },
              ),
            ] as const),
          )
          .pipe(
            Effect.andThen(records.touch),
            Effect.catchCause((cause) =>
              Effect.logWarning("A worktree's preparation was not kept", Cause.pretty(cause)),
            ),
          )

      // A preparation the server stopped in the middle of: the next launch there finishes it.
      if (
        (yield* records.all).some((record) =>
          record.owned.some((owned) => owned.prepared?.state === "preparing"),
        )
      ) {
        yield* records
          .change((current) =>
            Effect.succeed([
              undefined,
              current.map((record) => ({
                ...record,
                owned: record.owned.map(
                  (owned): OwnedWorktree =>
                    owned.prepared?.state === "preparing"
                      ? { ...owned, prepared: { ...owned.prepared, state: "interrupted" } }
                      : owned,
                ),
              })),
            ] as const),
          )
          .pipe(Effect.ignore)
      }

      const resolved = (target: string) =>
        fs.realPath(target).pipe(Effect.orElseSucceed(() => target))

      /** Whether something is at `target`, a dangling link included. */
      const isThere = (target: string) =>
        Effect.zipWith(
          fs.exists(target).pipe(Effect.orElseSucceed(() => false)),
          fs.readLink(target).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false),
          ),
          (exists, link) => exists || link,
        )

      /** `inner` relative to `outer` when it lies in it (`null` otherwise). */
      const inside = (outer: string, inner: string) =>
        isWithin(inner, outer) ? path.relative(outer, inner) : null

      /** The file `file` of the main checkout `own` into the worktree `folder`, a link as a link. */
      const copyOne = (own: string, folder: string, file: string) =>
        Effect.gen(function* () {
          const source = path.join(own, file)
          const target = path.join(folder, file)
          const link = yield* fs.readLink(source).pipe(Effect.option)
          if (link._tag === "Some") {
            const pointed = path.resolve(path.dirname(source), link.value)
            // Kept as it is when it points into the checkout; else to where it points.
            const kept = isWithin(pointed, own) ? link.value : pointed
            return yield* fs
              .symlink(kept, target)
              .pipe(
                Effect.mapError(() =>
                  WorkspacesMessages.text("skip.failed", { reason: "symlink" }),
                ),
              )
          }
          return yield* cloner.copy(source, target).pipe(Effect.mapError((error) => error.message))
        })

      /** The installed marks of `folder` (`.modules.yaml`), by their date: changed, a clone is not kept. */
      const marksOf = (folder: string) =>
        Effect.forEach(INSTALL_MARKS, (mark) =>
          fs.stat(path.join(folder, mark)).pipe(
            Effect.map(
              (info) =>
                `${mark}:${info.mtime._tag === "Some" ? info.mtime.value.getTime() : 0}:${info.size}`,
            ),
            Effect.orElseSucceed(() => `${mark}:-`),
          ),
        ).pipe(Effect.map((marks) => marks.join("|")))

      /** The folder `dir` of the main checkout cloned into the worktree, through `partial`. */
      const cloneOne = (own: string, folder: string, dir: string, partial: string) =>
        clones.withPermits(1)(
          Effect.gen(function* () {
            const source = path.join(own, dir)
            const target = path.join(folder, dir)
            yield* fs.remove(partial, { recursive: true, force: true }).pipe(Effect.ignore)
            const before = yield* marksOf(source)
            const done = yield* cloner.clone(source, partial).pipe(
              Effect.map((): Text | null => null),
              Effect.catch((error) =>
                Effect.succeed(
                  error.timedOut
                    ? WorkspacesMessages.text("skip.slow")
                    : WorkspacesMessages.text("skip.failed", {
                        reason: "cp",
                      }),
                ),
              ),
            )
            const why =
              done ??
              ((yield* marksOf(source)) !== before
                ? WorkspacesMessages.text("skip.changed")
                : yield* fs.rename(partial, target).pipe(
                    Effect.as(null),
                    Effect.orElseSucceed(() =>
                      WorkspacesMessages.text("skip.failed", { reason: "rename" }),
                    ),
                  ))
            if (why !== null) {
              yield* fs.remove(partial, { recursive: true, force: true }).pipe(Effect.ignore)
            }
            return why
          }),
        )

      /**
       * What git ignores in the main checkout `own` and a worktree may be offered, never what holds
       * the worktrees `root`, `.git`, `.daive` or Daive's home.
       */
      const offeredIn = (own: string, root: string) =>
        Effect.gen(function* () {
          const listed = yield* reads.ignored(own)
          const blocked = [inside(own, root), inside(own, yield* resolved(home.directory))].filter(
            (it): it is string => it !== null && it !== "",
          )
          // A home inside the checkout is blocked above; a checkout inside a home (the sandbox's
          // repositories) only holds its own files.
          return { entries: offered(listed.entries, blocked), truncated: listed.truncated }
        })

      /** The lockfile of the root that differs between the main checkout and the worktree. */
      const staleLockfileOf = (own: string, folder: string) =>
        Effect.gen(function* () {
          for (const name of LOCKFILES) {
            const read = (root: string) =>
              fs.readFileString(path.join(root, name)).pipe(Effect.orElseSucceed(() => null))
            const mine = yield* read(own)
            if (mine === null) continue
            return (yield* read(folder)) === mine ? null : name
          }
          return null
        })

      /**
       * Gives the worktree `folder` of `id` `count` ports of its own, written at once under the
       * records' lock so that two worktrees prepared together never get the same: the lowest slice
       * no worktree of any workspace holds and on which nothing answers. `null` when none is free.
       */
      const takePorts = (id: string, folder: string, count: number) =>
        records
          .change((current) =>
            Effect.gen(function* () {
              const held = current.flatMap((record) =>
                record.owned.flatMap((owned) => {
                  const ports = owned.prepared?.ports ?? null
                  return ports === null ? [] : [ports]
                }),
              )
              let ports: PortSlice | null = null
              for (const slice of freeSlicesOf(range, count, held)) {
                if ((yield* probe.answering(portsOf(slice))).length === 0) {
                  ports = slice
                  break
                }
              }
              if (ports === null) return [null, current] as const
              return [
                ports,
                current.map((record) =>
                  record.id !== id
                    ? record
                    : {
                        ...record,
                        owned: record.owned.map(
                          (owned): OwnedWorktree =>
                            owned.path === folder && owned.prepared !== undefined
                              ? { ...owned, prepared: { ...owned.prepared, ports } }
                              : owned,
                        ),
                      },
                ),
              ] as const
            }),
          )
          .pipe(
            Effect.tap(records.touch),
            Effect.catchCause((cause) =>
              Effect.as(
                Effect.logWarning("A worktree's ports were not kept", Cause.pretty(cause)),
                null,
              ),
            ),
          )

      /** The variables a process in the worktree `owned` of `record` gets. */
      const envOf = (
        record: { readonly recipe?: WorktreeRecipe | undefined },
        owned: OwnedWorktree,
      ): Readonly<Record<string, string>> =>
        worktreeEnvOf({
          ports: owned.prepared?.ports ?? null,
          name: path.basename(owned.path),
          recipe: record.recipe ?? DEFAULT_WORKTREE_RECIPE,
          allowed: (name) => !isReservedEnvName(name),
        })

      /**
       * The recipe's setup, run by my shell in the worktree `folder` of `id` with its variables,
       * what it prints into the run's log: how it ended. Never fails, whatever it does.
       */
      const runSetup = (
        id: string,
        folder: string,
        setup: NonNullable<WorktreeRecipe["setup"]>,
        context: PlaceContext,
      ) =>
        Effect.gen(function* () {
          // Read again: its ports were taken just before.
          const record = yield* records.get(id)
          const owned = record.owned.find((it) => it.path === folder)
          const env = owned === undefined ? {} : envOf(record, owned)
          yield* context.note(`setup: ${setup.command}`)
          const began = yield* Clock.currentTimeMillis
          const ran = yield* shell.run({
            cwd: folder,
            command: setup.command,
            limit: Duration.minutes(setup.timeoutMinutes),
            env,
            onChunk: context.print,
          })
          const ended = setupEndOf(
            setup.command,
            ran.end,
            (yield* Clock.currentTimeMillis) - began,
            setup.timeoutMinutes,
          )
          yield* context.note(setupLineOf(ended))
          return ended
        })

      const run = (
        id: string,
        folder: string,
        owned: OwnedWorktree & { readonly prepared: Prepared },
        what: Exclude<Preparation, "none">,
        context: PlaceContext,
        startedAt: number,
      ) =>
        Effect.gen(function* () {
          const record = yield* records.get(id)
          const own = yield* resolved(record.path)
          const mine = isMine(context.behind, owned.fromDefault)
          const recipe = record.recipe ?? DEFAULT_WORKTREE_RECIPE
          const previous = owned.prepared
          const skipped: Array<Skip> = []

          // 1. What git ignores in the main checkout, never what holds a worktree, `.git`, `.daive`
          // or Daive's home.
          const root = yield* resolved(path.dirname(folder))
          const { entries } = yield* offeredIn(own, root).pipe(
            Effect.catch(() => Effect.succeed({ entries: [], truncated: false })),
          )

          // 2. The plan, a folder only where the disk clones.
          const gitDir = yield* reads.gitDir(folder)
          const wantsFolders =
            what === "all" &&
            entries.some((entry) => entry.folder && takes(recipe, nameOf(entry.path)))
          const noClone = !wantsFolders
            ? null
            : gitDir === null
              ? WorkspacesMessages.text("noClone.disk")
              : yield* cloner.whyNot(gitDir, root)
          const plan = planRecipe({ entries, recipe, mine, noClone })
          const copy =
            what === "secrets" ? plan.copy.filter((file) => isSecretName(nameOf(file))) : plan.copy
          const clone = what === "secrets" ? [] : plan.clone
          if (what === "all") skipped.push(...plan.skipped)

          // 3. Only what this branch ignores too: anything else could be committed.
          const ignored = yield* reads
            .ignoredOf(folder, [...copy, ...clone.map(probeChildOf)])
            .pipe(Effect.orElseSucceed(() => new Set<string>()))
          const notIgnored = (file: string) => {
            skipped.push({ path: file, why: WorkspacesMessages.text("skip.notIgnored") })
          }

          // 4. The files, never over one that is there.
          const copied: Array<string> = []
          for (const file of copy) {
            if (!ignored.has(file)) {
              notIgnored(file)
              continue
            }
            const target = path.join(folder, file)
            if (!(yield* isThere(path.dirname(target)))) {
              skipped.push({ path: file, why: WorkspacesMessages.text("skip.folderMissing") })
            } else if (yield* isThere(target)) {
              skipped.push({ path: file, why: WorkspacesMessages.text("skip.alreadyThere") })
            } else {
              const failed = yield* copyOne(own, folder, file).pipe(
                Effect.as(null),
                Effect.catch((why) => Effect.succeed(why)),
              )
              if (failed === null) copied.push(file)
              else skipped.push({ path: file, why: failed })
            }
          }
          if (copied.length > 0) yield* context.note(`copied ${listOf(copied, "files")}`)

          // 5. The folders, cloned beside the worktree's git folder, then moved in place: git never
          // sees a half-cloned folder.
          const cloned: Array<string> = []
          const clonedAt = yield* Clock.currentTimeMillis
          const partials = gitDir === null ? null : path.join(gitDir, "daive-partial")
          if (partials !== null && clone.length > 0) {
            yield* fs.makeDirectory(partials, { recursive: true }).pipe(Effect.ignore)
          }
          const outcomes = yield* Effect.forEach(
            clone,
            (dir, index) =>
              Effect.gen(function* () {
                if (!ignored.has(probeChildOf(dir))) {
                  return WorkspacesMessages.text("skip.notIgnored")
                }
                const target = path.join(folder, dir)
                if (!(yield* isThere(path.dirname(target)))) {
                  return WorkspacesMessages.text("skip.folderMissing")
                }
                if (yield* isThere(target)) return WorkspacesMessages.text("skip.alreadyThere")
                if (partials === null) return WorkspacesMessages.text("noClone.disk")
                return yield* cloneOne(own, folder, dir, path.join(partials, String(index)))
              }),
            { concurrency: CLONES_AT_ONCE },
          )
          clone.forEach((dir, index) => {
            const why = outcomes[index] ?? null
            if (why === null) cloned.push(dir)
            else skipped.push({ path: dir, why })
          })
          if (partials !== null && clone.length > 0) {
            yield* fs.remove(partials, { recursive: true, force: true }).pipe(Effect.ignore)
          }
          if (cloned.length > 0) {
            const took = (yield* Clock.currentTimeMillis) - clonedAt
            yield* context.note(`cloned ${listOf(cloned, "folders")} in ${secondsOf(took)}`)
          }

          // 6. The dependencies cloned from a checkout whose lockfile differs: a head start only.
          const staleLockfile =
            what === "secrets"
              ? previous.staleLockfile
              : cloned.length > 0
                ? yield* staleLockfileOf(own, folder)
                : null

          // 7. Ports of its own, once: the lowest slice no worktree holds and nothing answers on.
          if (what === "all" && previous.ports === null && recipe.ports > 0) {
            const ports = yield* takePorts(id, folder, recipe.ports)
            yield* context.note(
              ports === null
                ? "no free ports"
                : ports.count === 1
                  ? `port ${ports.first}`
                  : `ports ${ports.first}-${ports.first + ports.count - 1}`,
            )
          }

          // 8. The setup, once, in a worktree that is mine; else held back for my own launch.
          let setup: PreparedSetup | null = previous.setup
          let setupHeldBack = false
          const wanted = recipe.setup
          if (wanted !== null && previous.setup?.state !== "done") {
            if (mine) setup = yield* runSetup(id, folder, wanted, context)
            else {
              setup = setupNotMine(wanted.command)
              setupHeldBack = true
              yield* context.note(setupLineOf(setup))
            }
          }

          // 9. What each copy weighs as Daive leaves it (after the setup, which may change them),
          // then ready.
          const facts = yield* Effect.forEach(copied, (file) =>
            fs.stat(path.join(folder, file)).pipe(
              Effect.map((info) => ({
                path: file,
                size: Number(info.size),
                mtimeMs: info.mtime._tag === "Some" ? info.mtime.value.getTime() : 0,
              })),
              Effect.option,
            ),
          )
          const kept = facts.flatMap((fact) => (fact._tag === "Some" ? [fact.value] : []))
          const keptPaths = new Set(kept.map((fact) => fact.path))
          const allCopied = [
            ...previous.copied.filter((copy) => !keptPaths.has(copy.path)),
            ...kept,
          ]
          const allCloned =
            what === "secrets" ? previous.cloned : [...new Set([...previous.cloned, ...cloned])]
          const allSkipped =
            what === "secrets"
              ? [...previous.skipped.filter((skip) => !keptPaths.has(skip.path)), ...skipped]
              : skipped
          const listedCloned = bounded(allCloned)
          const listedSkipped = bounded(allSkipped)
          if (allSkipped.length > 0 && what === "all") {
            yield* context.note(
              `left out ${listOf(
                allSkipped.map((skip) => skip.path),
                "paths",
              )}`,
            )
          }
          const endedAt = yield* Clock.currentTimeMillis
          yield* write(id, folder, (current) => ({
            ...current,
            state: "ready",
            endedAt,
            copied: allCopied,
            cloned: listedCloned.kept,
            skipped: listedSkipped.kept,
            more:
              (what === "secrets" ? previous.more : plan.more) +
              listedCloned.dropped +
              listedSkipped.dropped,
            heldBack: setupHeldBack || (what === "secrets" ? false : plan.heldBack),
            setup,
            staleLockfile,
            run: context.run,
          }))
          yield* context.note(`worktree ready in ${secondsOf(endedAt - startedAt)}`)
        })

      const prepare = Effect.fn("workspaces.WorktreePreparation.prepare")(
        (id: string, folder: string, context: PlaceContext) =>
          Effect.gen(function* () {
            const record = yield* records.get(id).pipe(Effect.option)
            if (record._tag === "None") return
            const owned = record.value.owned.find((it) => it.path === folder)
            const prepared = owned?.prepared
            if (owned === undefined || prepared === undefined) return
            const me = context.behind === "me"
            const working =
              me && prepared.state === "ready" && prepared.heldBack
                ? yield* busy.busy(folder, context.run)
                : false
            const what = preparationOf(prepared, { me, busy: working })
            if (what === "none") return
            const startedAt = yield* Clock.currentTimeMillis
            yield* write(id, folder, (current) => ({
              ...current,
              state: "preparing",
              startedAt,
              endedAt: null,
              run: context.run,
            }))
            yield* run(id, folder, { ...owned, prepared }, what, context, startedAt).pipe(
              Effect.onInterrupt(() =>
                Effect.flatMap(Clock.currentTimeMillis, (endedAt) =>
                  write(id, folder, (current) => ({ ...current, state: "interrupted", endedAt })),
                ),
              ),
              Effect.catchCause((cause) =>
                Cause.hasInterruptsOnly(cause)
                  ? Effect.interrupt
                  : Effect.gen(function* () {
                      yield* Effect.logWarning(
                        "A worktree's preparation failed",
                        Cause.pretty(cause),
                      )
                      const endedAt = yield* Clock.currentTimeMillis
                      yield* write(id, folder, (current) => ({
                        ...current,
                        state: "ready",
                        endedAt,
                      }))
                    }),
              ),
            )
          }).pipe(lockOf(folder).withPermits(1)),
      )

      /** The first folder of `target` or above it that exists: where the worktrees would go. */
      const existingFrom = (target: string): Effect.Effect<string> =>
        Effect.gen(function* () {
          let at = target
          while (!(yield* isThere(at)) && path.dirname(at) !== at) at = path.dirname(at)
          return at
        })

      const preview = Effect.fn("workspaces.WorktreePreparation.preview")((id: string) =>
        Effect.gen(function* () {
          const record = yield* records.get(id)
          if (record.kind !== "git") {
            return yield* refused(WorkspacesMessages.text("notGit", { name: record.name }))
          }
          const own = yield* resolved(record.path)
          const wanted = path.dirname(
            worktreePathFor({ path: own, worktrees: record.worktrees }, "x"),
          )
          const root = yield* resolved(wanted)
          const { entries, truncated } = yield* offeredIn(own, root)
          const recipe = record.recipe ?? DEFAULT_WORKTREE_RECIPE

          const groups = groupsOf(entries, (name) => takes(recipe, name))
          const noClone = yield* cloner.whyNot(own, yield* existingFrom(root))

          const defaultBranch = (yield* reads.facts(own)).defaultBranch
          const rootLockfile = yield* Effect.gen(function* () {
            for (const file of LOCKFILES) {
              if (yield* isThere(path.join(own, file))) return file
            }
            return null
          })
          const lockfile = yield* Effect.gen(function* () {
            if (defaultBranch === null) return null
            for (const file of LOCKFILES) {
              if (!(yield* isThere(path.join(own, file)))) continue
              const differs = yield* reads.differsFrom(own, defaultBranch, file)
              return differs === null ? null : { file, same: !differs }
            }
            return null
          })

          const lastReady = record.owned
            .flatMap((owned) =>
              owned.prepared?.state === "ready" && owned.prepared.endedAt !== null
                ? [
                    {
                      readyInMs: owned.prepared.endedAt - owned.prepared.startedAt,
                      at: owned.prepared.endedAt,
                    },
                  ]
                : [],
            )
            .toSorted((a, b) => b.at - a.at)[0]

          return {
            workspace: id,
            groups: groups.slice(0, PREVIEW_GROUPS_AT_MOST),
            more: Math.max(0, groups.length - PREVIEW_GROUPS_AT_MOST),
            truncated,
            noClone,
            lockfile,
            suggestedSetup: rootLockfile === null ? null : suggestedSetupOf(rootLockfile),
            last: lastReady ?? null,
            readAt: yield* Clock.currentTimeMillis,
          } satisfies RecipePreview
        }),
      )

      const given = Effect.fn("workspaces.WorktreePreparation.given")((cwd: string) =>
        Effect.gen(function* () {
          const real = yield* resolved(cwd)
          for (const record of yield* records.all) {
            const owned = record.owned.find((it) => it.path === real || it.path === cwd)
            if (owned?.prepared === undefined) continue
            return {
              env: envOf(record, owned),
              told: toldOf(owned.prepared),
            } satisfies WorktreeGiven
          }
          return NOTHING_GIVEN
        }),
      )

      return WorktreePreparation.of({ prepare, preview, given })
    }),
  )
}
