import { type Launchable, type Workspace, worksIn } from "@daive/sdk/contracts"
import { canFeed, type Feeding, PER_DAY } from "../../shared/index.ts"

/** How the base is fed by itself, as its form holds it. Pure. */

export interface FeedingDraft {
  readonly agent: string | null
  readonly workspace: string | null
  /** As typed. */
  readonly perDay: string
}

export const draftOf = (feeding: Feeding | null): FeedingDraft => ({
  agent: feeding?.agent ?? null,
  workspace: feeding?.workspace ?? null,
  perDay: String(feeding?.perDay ?? 5),
})

/** The agents that can feed the base: those that name every tool it takes, as the server asks. */
export const keepersOf = (launchables: ReadonlyArray<Launchable>): ReadonlyArray<Launchable> =>
  launchables.filter((one) => one.subject.kind === "agent" && canFeed(one))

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
  draft: FeedingDraft,
  agents: ReadonlyArray<Launchable>,
  workspaces: ReadonlyArray<Workspace>,
): FeedingDraft => {
  const agent = draft.agent ?? (agents.length === 1 ? (agents[0]?.subject.name ?? null) : null)
  const folders = foldersOf(
    agents.find((one) => one.subject.name === agent),
    workspaces,
  )
  const only = folders.length === 1 ? (folders[0]?.id ?? null) : null
  return { ...draft, agent, workspace: draft.workspace ?? only }
}

export type FeedingProblem = "agent" | "agentGone" | "workspace" | "workspaceGone" | "perDay"

const perDayOf = (typed: string): number | null => {
  const text = typed.trim()
  const count = /^\d{1,3}$/.test(text) ? Number(text) : 0
  return count >= PER_DAY.min && count <= PER_DAY.max ? count : null
}

/** What keeps `draft` from being saved, in the order of the form. */
export const problemsOf = (
  draft: FeedingDraft,
  agents: ReadonlyArray<Launchable>,
  workspaces: ReadonlyArray<Workspace>,
): ReadonlyArray<FeedingProblem> => {
  const agent = agents.find((one) => one.subject.name === draft.agent)
  const isThere = foldersOf(agent, workspaces).some((one) => one.id === draft.workspace)
  return [
    ...(draft.agent === null
      ? (["agent"] as const)
      : agent === undefined
        ? (["agentGone"] as const)
        : []),
    ...(draft.workspace === null
      ? (["workspace"] as const)
      : isThere
        ? []
        : (["workspaceGone"] as const)),
    ...(perDayOf(draft.perDay) === null ? (["perDay"] as const) : []),
  ]
}

/** What is sent of `draft`; `null` while something is missing. */
export const feedingOf = (draft: FeedingDraft, paused: boolean): Feeding | null => {
  const { agent, workspace } = draft
  const perDay = perDayOf(draft.perDay)
  return agent === null || workspace === null || perDay === null
    ? null
    : { agent, workspace, paused, perDay }
}
