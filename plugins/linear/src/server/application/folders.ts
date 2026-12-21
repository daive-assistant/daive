import {
  type FilterNode,
  literal,
  parseFilter,
  Refused,
  type Workspace,
} from "@daive/sdk/contracts"
import {
  type AuthoredFilesEnv,
  type AuthoredFolder,
  makeAuthoredFiles,
  Runs,
  Workspaces,
} from "@daive/sdk/server"
import { Clock, Effect, Schema, type Scope, Stream, SubscriptionRef } from "effect"
import { LinearMessages as M } from "../../messages.ts"
import {
  branchNames,
  dayOf,
  ISSUE_FILTER,
  ISSUE_KIND,
  type Issue,
  issueMatches,
  openBlockersOf,
  type StartsFrom,
  type UnreadableFile,
} from "../../shared/index.ts"
import {
  type FolderChoice,
  type FolderRule,
  folderOf,
  lastRunBranch,
  ruleIdOf,
} from "../domain/folder.ts"
import type { Sync } from "./sync.ts"
import type { Following } from "./views.ts"

/**
 * The folder rules and where a `Start` starts from.
 *
 * A rule is a file of the project's `linear/folders/` (`{ version: 1, filter, repository }`, in
 * git): the issues its filter keeps start in a folder of that repository. One that cannot be read
 * is never rewritten; the others work. An issue that an open issue blocks starts from the branch
 * that blocker is worked on here: the branch of the last run on it, else of a worktree whose branch
 * names it, else the default branch.
 */

/** A rule's file. */
export const FolderRuleFile = Schema.Struct({
  version: Schema.Literal(1),
  filter: Schema.String,
  repository: Schema.String,
})
export type FolderRuleFile = typeof FolderRuleFile.Type

/** How many runs on the blocker are looked at for its branch. */
const RUNS_LOOKED_AT = 50

/** A repository as a rule names it: a host and a path, or a path; no space, no `..`. */
const isRepository = (text: string): boolean =>
  /^[^\s/]+(\/[^\s/]+)+$/.test(text) && !text.split("/").includes("..")

export interface Folders {
  /** The rules that read, now. */
  readonly rules: () => ReadonlyArray<FolderRule>
  /** Once at once, then on every change of the rules. */
  readonly changes: Stream.Stream<ReadonlyArray<FolderRule>>
  /** Where `issue` starts among `workspaces`, and the rule that said so. Pure, given the rules of the moment. */
  readonly choiceOf: (issue: Issue, workspaces: ReadonlyArray<Workspace>) => FolderChoice
  /**
   * Writes a rule: the issues `filter` keeps start in `repository`. A rule of the same filter is
   * changed, else a new file is made.
   */
  readonly save: (input: {
    readonly filter: string
    readonly repository: string
  }) => Effect.Effect<void, Refused>
  /** What `issue` starts from: its only open blocker and the branch it is worked on here; `null` without exactly one. */
  readonly startsFrom: (issue: Issue) => Effect.Effect<StartsFrom | null>
}

/**
 * The rules of the folder that cannot be read, each named as the repository has it
 * (`folders/<id>.json`), with why: a file that is not one, a filter that does not read, a
 * repository that is not a host and a path. Pure.
 */
export const unreadableRulesOf = (
  folder: AuthoredFolder<FolderRuleFile>,
): ReadonlyArray<UnreadableFile> => {
  const named = (file: { readonly id: string; readonly file: string }) =>
    `folders/${file.file.split(/[\\/]/).at(-1) ?? `${file.id}.json`}`
  const unreadable = folder.unreadable.map((one) => ({
    file: named(one),
    reason: literal(one.reason),
  }))
  for (const file of folder.files) {
    const parsed = parseFilter(ISSUE_FILTER, file.value.filter)
    if (parsed._tag !== "Ok") unreadable.push({ file: named(file), reason: parsed.error.message })
    else if (!isRepository(file.value.repository.trim())) {
      unreadable.push({ file: named(file), reason: M.text("folder.refused.repository") })
    }
  }
  return unreadable.toSorted((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
}

export const makeFolders = (input: {
  readonly sync: Sync
  readonly following: Following
  /** Where the rules that cannot be read are kept, for the page to name them. */
  readonly unreadable: SubscriptionRef.SubscriptionRef<ReadonlyArray<UnreadableFile>>
}): Effect.Effect<Folders, never, AuthoredFilesEnv | Runs | Workspaces | Scope.Scope> =>
  Effect.gen(function* () {
    const { sync, following } = input
    const files = yield* makeAuthoredFiles({
      folder: "folders",
      schema: FolderRuleFile,
      version: 1,
    })
    // A rule that cannot be read is named, never rewritten; the others work.
    yield* files.changes.pipe(
      Stream.runForEach((folder) =>
        SubscriptionRef.set(input.unreadable, unreadableRulesOf(folder)),
      ),
      Effect.forkScoped,
    )
    const runs = yield* Runs
    const workspaces = yield* Workspaces
    const clock = yield* Clock.Clock

    let me: string | null = yield* sync.myHandle
    yield* sync.state.pipe(
      Stream.runForEach((state) =>
        Effect.sync(() => {
          if (state._tag === "Ready" && state.me !== null) me = state.me.handle
        }),
      ),
      Effect.forkScoped,
    )

    const rulesOf = (folder: {
      readonly files: ReadonlyArray<{ readonly id: string; readonly value: FolderRuleFile }>
    }): ReadonlyArray<FolderRule> =>
      folder.files.flatMap((file) => {
        const parsed = parseFilter(ISSUE_FILTER, file.value.filter)
        if (parsed._tag !== "Ok" || !isRepository(file.value.repository.trim())) return []
        return [
          {
            id: file.id,
            text: file.value.filter,
            filter: parsed.filter,
            repository: file.value.repository.trim(),
          },
        ]
      })

    const rules = () => rulesOf(files.peek())

    const choiceOf = (issue: Issue, all: ReadonlyArray<Workspace>): FolderChoice => {
      const context = {
        linearViews: following.current().get(issue.id) ?? [],
        today: dayOf(clock.currentTimeMillisUnsafe()),
      }
      return folderOf(issue, all, rules(), (filter: FilterNode) =>
        issueMatches(filter, issue, context, me),
      )
    }

    const save = Effect.fn("linear.Folders.save")(function* (asked: {
      readonly filter: string
      readonly repository: string
    }) {
      const filter = asked.filter.trim()
      const repository = asked.repository.trim()
      const parsed = parseFilter(ISSUE_FILTER, filter)
      if (filter === "" || parsed._tag !== "Ok") {
        return yield* new Refused({ message: M.text("folder.refused.filter") })
      }
      if (!isRepository(repository)) {
        return yield* new Refused({ message: M.text("folder.refused.repository") })
      }
      const held = yield* files.current
      const same = held.files.find((file) => file.value.filter.trim() === filter)
      const taken = new Set([...held.files, ...held.unreadable].map((file) => file.id))
      const base = ruleIdOf(filter)
      let id = same?.id ?? base
      for (let n = 2; same === undefined && taken.has(id); n++) id = `${base}-${n}`
      yield* files.write(id, { version: 1, filter, repository }).pipe(
        Effect.mapError(
          () =>
            new Refused({
              message: M.text("folder.refused.write", { file: `folders/${id}.json` }),
            }),
        ),
      )
    })

    /** The branch the blocker `blocker` is worked on here, or `null`. */
    const branchOfBlocker = (blocker: { readonly id: string; readonly key: string }) =>
      Effect.gen(function* () {
        const ran = yield* runs.list({
          target: { kind: ISSUE_KIND, id: blocker.id },
          limit: RUNS_LOOKED_AT,
        })
        const fromRun = lastRunBranch(ran)
        if (fromRun !== null) return fromRun
        const held = yield* sync.byId(blocker.id)
        const branchName = held === null || held.branchName === "" ? null : held.branchName
        for (const workspace of yield* workspaces.list) {
          if (!workspace.available || workspace.kind !== "git") continue
          const git = yield* workspaces.git(workspace.id).pipe(Effect.option)
          if (git._tag === "None") continue
          const found = git.value.worktrees.find(
            (one) => one.branch !== null && branchNames(one.branch, blocker.key, branchName),
          )
          if (found?.branch != null) return found.branch
        }
        return null
      })

    const startsFrom = Effect.fn("linear.Folders.startsFrom")(function* (issue: Issue) {
      const openKeys = openBlockersOf(issue)
      const open = issue.blockers.filter((one) => openKeys.includes(one.key))
      const [only] = open
      if (only === undefined || open.length !== 1) return null
      const held = yield* sync.byId(only.id)
      return {
        blocker: only.key,
        state: held?.state.name ?? null,
        branch: yield* branchOfBlocker(only),
      } satisfies StartsFrom
    })

    return {
      rules,
      changes: Stream.map(files.changes, rulesOf),
      choiceOf,
      save,
      startsFrom,
    }
  })
