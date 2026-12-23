import { type Launchable, NEW_GATHER, type Workspace, worksIn } from "@daive/sdk/contracts"
import { followProblemOf, WatchSettings } from "../../shared/index.ts"

/** How I follow a channel, as the form holds it (pure). */

export interface Draft {
  readonly channel: string | null
  readonly agent: string | null
  readonly workspace: string | null
  readonly quietMs: number
  readonly atMostMs: number
  /** As typed. */
  readonly perDay: string
}

export const NEW_DRAFT: Draft = {
  channel: null,
  agent: null,
  workspace: null,
  ...NEW_GATHER,
  perDay: "40",
}

export const draftOf = (settings: WatchSettings): Draft => ({
  channel: settings.channel,
  agent: settings.agent,
  workspace: settings.workspace,
  quietMs: settings.quietMs,
  atMostMs: settings.atMostMs,
  perDay: String(settings.perDay),
})

/** The agents that can follow a channel. */
export const agentsOf = (launchables: ReadonlyArray<Launchable>): ReadonlyArray<Launchable> =>
  launchables.filter((one) => one.subject.kind === "agent" && followProblemOf(one) === null)

/** The folders `agent` works in, those that are there. */
export const foldersOf = (
  agent: Launchable | undefined,
  workspaces: ReadonlyArray<Workspace>,
): ReadonlyArray<Workspace> =>
  workspaces.filter(
    (one) => one.available && (agent === undefined || worksIn(agent, one.id, workspaces)),
  )

/** `draft`, with what there is no choice about: the one agent, then the one folder. */
export const filledOf = (
  draft: Draft,
  agents: ReadonlyArray<Launchable>,
  workspaces: ReadonlyArray<Workspace>,
): Draft => {
  const agent = draft.agent ?? (agents.length === 1 ? (agents[0]?.subject.name ?? null) : null)
  const folders = foldersOf(
    agents.find((one) => one.subject.name === agent),
    workspaces,
  )
  const only = folders.length === 1 ? (folders[0]?.id ?? null) : null
  return { ...draft, agent, workspace: draft.workspace ?? only }
}

export type Problem = "channel" | "agent" | "agentGone" | "workspace" | "workspaceGone" | "perDay"

const PER_DAY = { min: 1, max: 100 } as const

/** What is typed for a day, as a number; `null` when it is not one Daive takes. */
const perDayOf = (typed: string): number | null => {
  const text = typed.trim()
  const count = /^\d{1,3}$/.test(text) ? Number(text) : 0
  return count >= PER_DAY.min && count <= PER_DAY.max ? count : null
}

/** What keeps `draft` from being saved, in the order of the form. */
export const problemsOf = (
  draft: Draft,
  agents: ReadonlyArray<Launchable>,
  workspaces: ReadonlyArray<Workspace>,
): ReadonlyArray<Problem> => {
  const agent = agents.find((one) => one.subject.name === draft.agent)
  const folders = foldersOf(agent, workspaces)
  const isThere = folders.some((one) => one.id === draft.workspace)
  return [
    ...(draft.channel === null ? (["channel"] as const) : []),
    ...(draft.agent === null ? (["agent"] as const) : []),
    ...(draft.agent !== null && agent === undefined ? (["agentGone"] as const) : []),
    ...(draft.workspace === null ? (["workspace"] as const) : []),
    ...(draft.workspace !== null && !isThere ? (["workspaceGone"] as const) : []),
    ...(perDayOf(draft.perDay) === null ? (["perDay"] as const) : []),
  ]
}

/** What is sent of `draft`; `null` while something is missing. */
export const settingsOf = (draft: Draft): WatchSettings | null => {
  const { channel, agent, workspace, quietMs, atMostMs } = draft
  const perDay = perDayOf(draft.perDay)
  return channel === null || agent === null || workspace === null || perDay === null
    ? null
    : WatchSettings.make({ channel, agent, workspace, quietMs, atMostMs, perDay })
}

/** Whether two drafts would save the same. */
export const isSameDraft = (a: Draft, b: Draft): boolean =>
  a.channel === b.channel &&
  a.agent === b.agent &&
  a.workspace === b.workspace &&
  a.quietMs === b.quietMs &&
  a.atMostMs === b.atMostMs &&
  a.perDay.trim() === b.perDay.trim()
