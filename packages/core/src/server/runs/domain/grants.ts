import {
  dryRunModeOf,
  type Grant,
  ME_GRANT,
  MODE_ORDER,
  modeAtMost,
  narrow,
  type PermissionMode,
  ROOT,
  type Run,
} from "@daive/sdk/contracts"

/**
 * How a launch comes about, as the grant it gets needs to know:
 * - `Me`: the launch dialog, "Run again", my go-ahead to a firing that waited.
 * - `Alone`: a rule that fired with no go-ahead of mine (`rule`), a plugin alone (`nobody`); `mine`
 *   is my default permission mode at that moment.
 * - `Step`: a step of a run (`scope.children`), whose grant is `parent`.
 * - `Claude`: Claude, from a session whose grant is `session` and whose mode is `mode`, after my
 *   card.
 * - `ClaudeAlone`: the same with no card, as I let it (Buddy, in its space): something I set up
 *   acts without my gesture, so `rule` answers for it.
 * - `PluginSession`: a session a plugin opens outside of any run.
 */
export type LaunchOrigin =
  | { readonly _tag: "Me" }
  | { readonly _tag: "Alone"; readonly behind: "rule" | "nobody"; readonly mine: PermissionMode }
  | { readonly _tag: "Step"; readonly parent: Grant }
  | { readonly _tag: "Claude"; readonly session: Grant; readonly mode: PermissionMode }
  | {
      readonly _tag: "ClaudeAlone"
      readonly session: Grant
      readonly mode: PermissionMode
    }
  | { readonly _tag: "PluginSession"; readonly mine: PermissionMode }

const rankOf = (mode: PermissionMode) => MODE_ORDER.indexOf(mode)

/** The wider of two modes. */
const wider = (a: PermissionMode, b: PermissionMode): PermissionMode =>
  rankOf(a) >= rankOf(b) ? a : b

/** What a launch of `origin` may do. Pure. */
export const grantOf = (origin: LaunchOrigin): Grant => {
  switch (origin._tag) {
    case "Me":
      return ME_GRANT
    case "Alone":
      return { ...ROOT, behind: origin.behind, maxMode: origin.mine, gesture: false }
    case "Step":
      return narrow(origin.parent, { depth: origin.parent.depth - 1 })
    case "Claude":
      return narrow(origin.session, { maxMode: origin.mode, depth: origin.session.depth - 1 })
    case "ClaudeAlone":
      return narrow(origin.session, {
        behind: "rule",
        maxMode: origin.mode,
        depth: origin.session.depth - 1,
      })
    case "PluginSession":
      return {
        ...ROOT,
        behind: "rule",
        maxMode: wider(origin.mine, "acceptEdits"),
        gesture: false,
      }
  }
}

/**
 * The mode a session of `grant` opens in, its kind asking for `asked`, my default mode being
 * `mine` now. Behind me: `asked`, within `maxMode` (left out when nothing narrows my own default).
 * Otherwise my mode now still counts: `asked` (else mine) within the narrower of `maxMode` and
 * mine, so that a mode I lowered since the launch is followed by the next session. A dry run's
 * session asks before it acts: `default`, or `plan` (`dryRunModeOf`).
 */
export const openingMode = (
  grant: Grant,
  asked: PermissionMode | undefined,
  mine: PermissionMode,
): PermissionMode | undefined => {
  // Never wider than it would be live: `dryRunModeOf` only narrows.
  if (grant.shadow) return dryRunModeOf(liveMode(grant, asked, mine) ?? mine)
  return liveMode(grant, asked, mine)
}

const liveMode = (
  grant: Grant,
  asked: PermissionMode | undefined,
  mine: PermissionMode,
): PermissionMode | undefined => {
  if (grant.behind === "me") {
    if (asked === undefined && rankOf(mine) <= rankOf(grant.maxMode)) return undefined
    return modeAtMost(asked ?? mine, grant.maxMode)
  }
  return modeAtMost(asked ?? mine, modeAtMost(grant.maxMode, mine))
}

/** One run above a launch: its grant, and how many runs its tree started and are kept. */
export interface Ancestor {
  readonly grant: Grant
  /** The runs kept below it, at any depth: what its `starts` bounds. */
  readonly started: number
}

/**
 * Why one more launch below `ancestors` is refused, from the nearest up (a session that launches
 * counts as one): `depth` when the nearest may start no more in a row, `starts` when one of them
 * already started as many runs as its grant allows; `null` when it may go. Pure.
 */
export const refusedBelow = (ancestors: ReadonlyArray<Ancestor>): "depth" | "starts" | null => {
  const nearest = ancestors[0]
  if (nearest === undefined) return null
  if (nearest.grant.depth <= 0) return "depth"
  if (ancestors.some((one) => one.started >= one.grant.starts)) return "starts"
  return null
}

/** A root run that nobody started by hand: what the automation caps count. */
export const startedAlone = (run: Pick<Run, "parent" | "grant">): boolean =>
  run.parent === null && run.grant.behind !== "me"

/**
 * The runs above the one `id` names, nearest first (itself first), each with how many runs are
 * kept below it in `runs`. A parent no longer kept ends the chain.
 */
export const ancestorsOf = (
  runs: ReadonlyMap<string, Pick<Run, "id" | "parent" | "grant">>,
  id: string,
): ReadonlyArray<Ancestor> => {
  const below = new Map<string, number>()
  for (const run of runs.values()) {
    // Each kept run counts once for every run above it.
    const seen = new Set<string>()
    let parent = run.parent
    while (parent !== null && !seen.has(parent)) {
      seen.add(parent)
      below.set(parent, (below.get(parent) ?? 0) + 1)
      parent = runs.get(parent)?.parent ?? null
    }
  }
  const chain: Array<Ancestor> = []
  const seen = new Set<string>()
  let current = runs.get(id)
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id)
    chain.push({ grant: current.grant, started: below.get(current.id) ?? 0 })
    current = current.parent === null ? undefined : runs.get(current.parent)
  }
  return chain
}
