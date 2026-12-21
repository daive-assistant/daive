import {
  DaiveClient,
  type NavBadge,
  pluginClient,
  sourceStatusAtom,
  watchAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { LinearPlugin, type TeamValues } from "../../shared/index.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const LinearClient = pluginClient(LinearPlugin)

/** Whether Linear is set up, who I am there, my views and how the copy goes: alive across pages. */
export const linearAtom = watchAtom(LinearClient, "WatchLinear", undefined).pipe(Atom.keepAlive)

/** The navigation's badge: how many issues need me; nothing at zero or before Linear is set up. */
export const needsMeBadgeAtom = Atom.make((get): NavBadge | null => {
  const linear = get(linearAtom)
  if (!AsyncResult.isSuccess(linear) || linear.value._tag !== "Ready") return null
  const count = linear.value.needsMe
  return count === 0 ? null : { count, tone: "waiting" }
})

/** The key of a list: its view and its filter, as one text (a family compares its keys by value). */
export const issuesKeyOf = (view: string, filter: string): string => `${view}\u0000${filter}`

/**
 * The issues of a view that pass a filter (`issuesKeyOf`), 500 at most, and how many match. Kept
 * while shown: another filter is another subscription.
 */
export const issuesAtom = Atom.family((key: string) => {
  const at = key.indexOf("\u0000")
  return watchAtom(LinearClient, "WatchIssues", {
    view: key.slice(0, at),
    filter: key.slice(at + 1),
  })
})

/** How the reads of the copy go; none before the core said, or while no key is set. */
export const syncAtom = sourceStatusAtom(LinearPlugin, "synced")

/** Reads one instance of a source now; answers once its read ended. */
export const refreshAtom = DaiveClient.mutation("RefreshDataSource")

/** Makes or changes a view of mine; `WatchLinear` brings it back. */
export const saveViewAtom = LinearClient.mutation("SaveIssueView")

/** Removes a view of mine. */
export const removeViewAtom = LinearClient.mutation("RemoveIssueView")

/**
 * The page of an issue by its key: the issue from the copy at once, its comments once read, kept
 * current while shown. The server keeps an issue outside the copy read meanwhile.
 */
export const issueAtom = Atom.family((key: string) =>
  watchAtom(LinearClient, "WatchIssue", { key }),
)

/** My changes of issues, through the plugin's one door: each one's end, in order. */
export const applyAtom = LinearClient.mutation("ApplyIssueChanges")

/** My comment on an issue, as I wrote it. */
export const commentAtom = LinearClient.mutation("AddIssueComment")

/** A new issue of mine: its key. */
export const createAtom = LinearClient.mutation("CreateIssue")

/** What a team offers its issues (states, labels, members), for the pickers: by its key. */
export const teamValuesAtom = Atom.family((team: string) =>
  LinearClient.query("ListTeamValues", { team }),
)

/** What each of several teams offers (`ENG,WEB`), by key, once all were read. */
export const teamsValuesAtom = Atom.family((teams: string) =>
  Atom.make((get) =>
    AsyncResult.map(
      AsyncResult.all(teams.split(",").map((team) => get(teamValuesAtom(team)))),
      (values): ReadonlyMap<string, TeamValues> =>
        new Map(
          teams.split(",").flatMap((team, at) => {
            const one = values[at]
            return one === undefined ? [] : [[team, one] as const]
          }),
        ),
    ),
  ),
)

/** Writes a folder rule of mine: a file of the project's `linear/folders/`. */
export const saveFolderRuleAtom = LinearClient.mutation("SaveFolderRule")

/** A `Start` I made from the plugin's pages, until its run is seen: the issue's key, and when. */
export interface PendingStart {
  readonly key: string
  readonly at: number
}

/** The `Start`s whose runs are not seen yet: the toast of each waits for its run. */
export const pendingStartsAtom = Atom.make<ReadonlyArray<PendingStart>>([]).pipe(Atom.keepAlive)

/** Takes away what changed in Linear under an agent on these issues. */
export const dismissDriftAtom = LinearClient.mutation("DismissDrift")

/** The issues where Linear is behind what Daive sees, those I ignored left out: alive across pages. */
export const behindAtom = watchAtom(LinearClient, "WatchBehind", undefined).pipe(Atom.keepAlive)

/** Silences gaps as long as each stays the same. */
export const ignoreGapsAtom = LinearClient.mutation("IgnoreGaps")
