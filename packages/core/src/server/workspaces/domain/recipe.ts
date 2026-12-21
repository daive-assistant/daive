import {
  type Behind,
  type CommandEnd,
  isSecretName,
  isTextKey,
  type Prepared,
  type Text,
  takes,
  WorkspacesMessages,
  type WorktreeRecipe,
} from "@daive/sdk/contracts"

/** A path git ignores in the main checkout, relative to it; `folder`: listed as one (`dir/`). */
export interface IgnoredEntry {
  readonly path: string
  readonly folder: boolean
}

/** At most this many ignored entries are read of a checkout. */
export const IGNORED_AT_MOST = 5000
/** At most this many files copied, and folders cloned, into one worktree; the rest is counted. */
export const FILES_AT_MOST = 200
export const FOLDERS_AT_MOST = 100
/** At most this many paths kept in each list of `Prepared` (`cloned`, `skipped`). */
export const LISTED_AT_MOST = 100

/**
 * The output of `git ls-files -z --others --ignored --exclude-standard --directory`: one entry per
 * path, a folder ending with `/`. At most `IGNORED_AT_MOST`, `truncated` beyond.
 */
export const parseIgnored = (
  stdout: string,
): { readonly entries: ReadonlyArray<IgnoredEntry>; readonly truncated: boolean } => {
  const all = stdout
    .split("\0")
    .filter((it) => it !== "" && it !== "/")
    .map((it) =>
      it.endsWith("/")
        ? { path: it.replace(/\/+$/, ""), folder: true }
        : { path: it, folder: false },
    )
  return { entries: all.slice(0, IGNORED_AT_MOST), truncated: all.length > IGNORED_AT_MOST }
}

/** The last part of a relative path: `packages/a/node_modules` → `node_modules`. */
export const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

/** `a` is `b`, holds it, or lies in it (relative paths, `/`-separated). */
const related = (a: string, b: string) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)

/**
 * The entries ever offered: never one that is, holds or lies in a path of `blocked` (the worktrees
 * root, `.git`, `.daive`, Daive's home), so that a clone never copies a worktree into itself nor the
 * vault anywhere. Nor a folder git lists beside what it holds (`packages/` and `packages/a/` for
 * `packages/a/node_modules/`, when nothing of them is tracked): only the deepest is one.
 */
export const offered = (
  entries: ReadonlyArray<IgnoredEntry>,
  blocked: ReadonlyArray<string>,
): ReadonlyArray<IgnoredEntry> => {
  const kept = entries.filter(
    (entry) =>
      !blocked.some((path) => related(entry.path, path)) &&
      !entry.path.split("/").some((part) => part === ".git" || part === ".daive"),
  )
  const holders = new Set<string>()
  for (const entry of kept) {
    const parts = entry.path.split("/")
    for (let length = 1; length < parts.length; length++) {
      holders.add(parts.slice(0, length).join("/"))
    }
  }
  return kept.filter((entry) => !(entry.folder && holders.has(entry.path)))
}

/** What a new worktree gets: the files copied, the folders cloned, and what was left out, why. */
export interface RecipePlan {
  readonly copy: ReadonlyArray<string>
  readonly clone: ReadonlyArray<string>
  readonly skipped: ReadonlyArray<{ readonly path: string; readonly why: Text }>
  /** Taken paths beyond the caps. */
  readonly more: number
  /** A secret was left out because the branch is not mine. */
  readonly heldBack: boolean
}

/**
 * Pure, the same for the preview and the preparation: of `entries`, what the recipe takes; a secret
 * only when the worktree is `mine`; a folder only when the disk clones (`noClone`: why not), never
 * copied in full. At most `FILES_AT_MOST` files and `FOLDERS_AT_MOST` folders, the rest counted.
 */
export const planRecipe = (input: {
  readonly entries: ReadonlyArray<IgnoredEntry>
  readonly recipe: WorktreeRecipe
  readonly mine: boolean
  readonly noClone: Text | null
}): RecipePlan => {
  const copy: Array<string> = []
  const clone: Array<string> = []
  const skipped: Array<{ readonly path: string; readonly why: Text }> = []
  let more = 0
  let heldBack = false
  for (const entry of input.entries) {
    const name = nameOf(entry.path)
    if (!takes(input.recipe, name)) continue
    if (isSecretName(name) && !input.mine) {
      heldBack = true
      skipped.push({ path: entry.path, why: WorkspacesMessages.text("skip.notMine") })
      continue
    }
    if (entry.folder) {
      if (input.noClone !== null) {
        skipped.push({ path: entry.path, why: WorkspacesMessages.text("skip.noClone") })
      } else if (clone.length < FOLDERS_AT_MOST) clone.push(entry.path)
      else more++
    } else if (copy.length < FILES_AT_MOST) copy.push(entry.path)
    else more++
  }
  return { copy, clone, skipped, more, heldBack }
}

/**
 * The ignored `entries` grouped by name (`node_modules`: 12 folders): the taken ones first, then
 * the most numerous, then by name. Each with up to three paths as examples.
 */
export const groupsOf = (
  entries: ReadonlyArray<IgnoredEntry>,
  isTaken: (name: string) => boolean,
): ReadonlyArray<{
  readonly name: string
  readonly files: number
  readonly folders: number
  readonly examples: ReadonlyArray<string>
}> => {
  const byName = new Map<string, { files: number; folders: number; examples: Array<string> }>()
  for (const entry of entries) {
    const name = nameOf(entry.path)
    if (!/^[^/\n\0]{1,255}$/.test(name)) continue
    const group = byName.get(name) ?? { files: 0, folders: 0, examples: [] }
    if (entry.folder) group.folders++
    else group.files++
    if (group.examples.length < 3) group.examples.push(entry.path)
    byName.set(name, group)
  }
  return [...byName.entries()]
    .map(([name, group]) => ({ name, ...group }))
    .toSorted(
      (a, b) =>
        Number(isTaken(b.name)) - Number(isTaken(a.name)) ||
        b.files + b.folders - (a.files + a.folders) ||
        a.name.localeCompare(b.name),
    )
}

/** Whether what Daive puts in the worktree is mine: my launch, or a branch Daive made from the default one. */
export const isMine = (behind: Behind, fromDefault: boolean | undefined): boolean =>
  behind === "me" || fromDefault === true

/**
 * What a placement does to a worktree Daive made: `none`; `all` that is missing; or only the
 * `secrets` a rule's launch held back, now that I launch there and no session works in it.
 */
export type Preparation = "none" | "all" | "secrets"

export const preparationOf = (
  prepared: Prepared | undefined,
  now: { readonly me: boolean; readonly busy: boolean },
): Preparation => {
  if (prepared === undefined) return "none"
  if (prepared.state !== "ready") return "all"
  return prepared.heldBack && now.me && !now.busy ? "secrets" : "none"
}

/**
 * The path `git check-ignore` is asked about for a folder: one of its children, since a rule
 * `node_modules/` does not match a folder that is not there yet.
 */
export const probeChildOf = (folder: string): string => `${folder}/.daive-probe`

/** `skipped` kept to `LISTED_AT_MOST`, with how many were dropped. */
export const bounded = <A>(
  items: ReadonlyArray<A>,
): { readonly kept: ReadonlyArray<A>; readonly dropped: number } => ({
  kept: items.slice(0, LISTED_AT_MOST),
  dropped: Math.max(0, items.length - LISTED_AT_MOST),
})

/**
 * The copies changed since Daive left them: their size or date differs now. One that is gone
 * (`null`) does not count: nothing of it is lost by removing the worktree.
 */
export const changedCopiesOf = (
  copied: Prepared["copied"],
  now: (path: string) => { readonly size: number; readonly mtimeMs: number } | null,
): ReadonlyArray<string> =>
  copied
    .filter((copy) => {
      const found = now(copy.path)
      return found !== null && (found.size !== copy.size || found.mtimeMs !== copy.mtimeMs)
    })
    .map((copy) => copy.path)

/** The lockfiles compared at the root of both checkouts. */
export const LOCKFILES: ReadonlyArray<string> = [
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
]

/** The files a package manager rewrites when it installs, watched while a `node_modules` is cloned. */
export const INSTALL_MARKS: ReadonlyArray<string> = [".modules.yaml", ".package-lock.json"]

/** `1.4 s`: a duration for a line of a run's log, which is plain text. */
export const secondsOf = (ms: number): string => `${(Math.round(ms / 100) / 10).toFixed(1)} s`

/** `a, b` or `a and 11 more`: a list of paths for a line of a run's log. */
export const listOf = (paths: ReadonlyArray<string>, what: string): string =>
  paths.length <= 3 ? paths.join(", ") : `${paths[0]} and ${paths.length - 1} more ${what}`

/** What a worktree gets when Daive makes it, before anything is done. */
export const preparingFrom = (at: number): Prepared => ({
  state: "preparing",
  startedAt: at,
  endedAt: null,
  copied: [],
  cloned: [],
  skipped: [],
  more: 0,
  heldBack: false,
  staleLockfile: null,
  ports: null,
  setup: null,
  run: null,
})

/**
 * The setup a lockfile at the root suggests: an install that reads the lockfile as it is and, where
 * the manager can, its cache only. Shown on the page, never run unless I save it.
 */
export const suggestedSetupOf = (lockfile: string): string | null => {
  switch (lockfile) {
    case "pnpm-lock.yaml":
      return "pnpm install --offline --frozen-lockfile"
    case "package-lock.json":
      return "npm ci --offline"
    case "yarn.lock":
      return "yarn install --frozen-lockfile --offline"
    case "bun.lock":
      return "bun install --frozen-lockfile"
    default:
      return null
  }
}

/** What a worktree keeps of its setup. */
export type PreparedSetup = NonNullable<Prepared["setup"]>

/** The setup `command`, not run because the branch is not mine: my own launch plays it. */
export const setupNotMine = (command: string): PreparedSetup => ({
  command,
  state: "notRun",
  exitCode: null,
  durationMs: null,
  why: WorkspacesMessages.text("setup.notMine"),
})

/**
 * How the setup `command` ended (`ShellCommands`): done on exit 0, failed otherwise, with its code,
 * or why it has none (stopped at its limit, or never started). A run stopped while it ran is not
 * here: the whole preparation is interrupted.
 */
export const setupEndOf = (
  command: string,
  end: CommandEnd,
  durationMs: number,
  timeoutMinutes: number,
): PreparedSetup => {
  switch (end._tag) {
    case "Exited":
      return {
        command,
        state: end.code === 0 ? "done" : "failed",
        exitCode: end.code,
        durationMs,
        why: null,
      }
    case "TimedOut":
    case "Stopped":
      return {
        command,
        state: "failed",
        exitCode: null,
        durationMs,
        why: WorkspacesMessages.text("setup.timedOut", { minutes: timeoutMinutes }),
      }
    case "NotStarted":
      return {
        command,
        state: "failed",
        exitCode: null,
        durationMs,
        why: WorkspacesMessages.text("setup.notStarted"),
      }
  }
}

/** The line of the run's log that tells how the setup ended: plain text, never what it printed. */
export const setupLineOf = (setup: PreparedSetup): string => {
  switch (setup.state) {
    case "done":
      return `setup done in ${secondsOf(setup.durationMs ?? 0)}`
    case "notRun":
      return "setup not run: this branch is not mine"
    case "running":
      return "setup running"
    case "failed":
      return setup.exitCode !== null
        ? `setup failed: exit ${setup.exitCode} after ${secondsOf(setup.durationMs ?? 0)}`
        : setup.why !== null && isTextKey(setup.why) && setup.why.key.endsWith("setup.notStarted")
          ? "setup could not start"
          : `setup stopped after ${Math.max(1, Math.round((setup.durationMs ?? 0) / 60_000))} min`
  }
}
