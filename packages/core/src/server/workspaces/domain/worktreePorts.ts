import type { AppMode, Prepared, WorktreeRecipe } from "@daive/sdk/contracts"

/** The ports a worktree holds: `count` of them from `first`. */
export interface PortSlice {
  readonly first: number
  readonly count: number
}

/** Where the worktrees' ports are taken, below Daive's own (6100 and beyond). */
export interface PortRange {
  readonly first: number
  readonly last: number
}

/** Each worktree's ports start on a multiple of this from the range's first. */
export const SLICE = 10

/**
 * The ports of the worktrees: 4100 to 4999 for the real Daive, 5100 to 5199 for a sandbox or a
 * test, so that one never takes what the other gave.
 */
export const portRangeOf = (mode: AppMode): PortRange =>
  mode === "production" ? { first: 4100, last: 4999 } : { first: 5100, last: 5199 }

/** The ports of `slice`, in order. */
export const portsOf = (slice: PortSlice): ReadonlyArray<number> =>
  Array.from({ length: slice.count }, (_, index) => slice.first + index)

/**
 * The slices of `count` ports of `range` that no slice of `held` overlaps, lowest first: each
 * starts at `range.first + SLICE × k` and ends within the range. None when `count` is 0.
 */
export const freeSlicesOf = (
  range: PortRange,
  count: number,
  held: ReadonlyArray<PortSlice>,
): ReadonlyArray<PortSlice> => {
  if (count <= 0) return []
  const free: Array<PortSlice> = []
  for (let first = range.first; first + count - 1 <= range.last; first += SLICE) {
    const end = first + Math.max(count, SLICE)
    const overlaps = held.some((it) => it.first < end && first < it.first + it.count)
    if (!overlaps) free.push({ first, count })
  }
  return free
}

/** `{port}`, `{port+N}`, `{name}`. */
const PLACEHOLDER = /\{(port(?:\+(\d{1,3}))?|name)\}/g

/**
 * A value of the recipe with its placeholders filled: `{port}` the first port, `{port+N}` the
 * N-th after it, `{name}` the worktree's folder. `null` when it asks for a port the worktree does
 * not have.
 */
export const filledValueOf = (
  value: string,
  input: { readonly ports: PortSlice | null; readonly name: string },
): string | null => {
  let missing = false
  const filled = value.replace(PLACEHOLDER, (_, what: string, offset: string | undefined) => {
    if (what === "name") return input.name
    const n = offset === undefined ? 0 : Number(offset)
    if (input.ports === null || n >= input.ports.count) {
      missing = true
      return ""
    }
    return String(input.ports.first + n)
  })
  return missing ? null : filled
}

/**
 * What every process of a worktree Daive prepared gets: `DAIVE_WORKTREE` (its folder),
 * `DAIVE_PORT` and `DAIVE_PORTS` when it holds ports, then the recipe's own variables (never one
 * `allowed` refuses, never one whose port it lacks). Never `PORT` unless the recipe asks for it.
 */
export const worktreeEnvOf = (input: {
  readonly ports: PortSlice | null
  readonly name: string
  readonly recipe: WorktreeRecipe
  readonly allowed: (name: string) => boolean
}): Readonly<Record<string, string>> => {
  const env: Record<string, string> = {}
  for (const variable of input.recipe.env) {
    if (!input.allowed(variable.name)) continue
    const value = filledValueOf(variable.value, input)
    if (value !== null) env[variable.name] = value
  }
  env.DAIVE_WORKTREE = input.name
  if (input.ports !== null) {
    env.DAIVE_PORT = String(input.ports.first)
    env.DAIVE_PORTS = portsOf(input.ports).join(",")
  }
  return env
}

/** What Claude is told of the worktree it works in: only what is true. */
export interface WorktreeTold {
  readonly ports: PortSlice | null
  /** The lockfile that differs from the one the dependencies were cloned with. */
  readonly staleLockfile: string | null
  /** The setup that failed, with its exit code (`null`: it was stopped). */
  readonly setupFailed: { readonly command: string; readonly exitCode: number | null } | null
}

/** What `prepared` tells Claude; `null` when there is nothing to tell. */
export const toldOf = (prepared: Prepared): WorktreeTold | null => {
  const told: WorktreeTold = {
    ports: prepared.ports,
    staleLockfile: prepared.staleLockfile,
    setupFailed:
      prepared.setup?.state === "failed"
        ? { command: prepared.setup.command, exitCode: prepared.setup.exitCode }
        : null,
  }
  return told.ports === null && told.staleLockfile === null && told.setupFailed === null
    ? null
    : told
}
