import { CORE_RELATIONS, type LinkedEnd } from "@daive/sdk/contracts"
import type { Text as TextValue } from "@daive/sdk/i18n"
import { Schema } from "effect"
import { LinearMessages as M } from "../messages.ts"
import {
  GAP_IDS,
  type Gap,
  ISSUE_KIND,
  type Issue,
  NOT_STARTED_TYPES,
  startMoveOf,
  type Team,
  type Work,
} from "./model.ts"

/**
 * Where Linear is behind what Daive sees: two gaps only. `start`, work on an issue here while
 * Linear says it has not started; `link`, a target linked to it whose address Linear does not hold
 * among its attachments. Daive proposes, I decide: nothing is written alone, and a guessed
 * evidence is said, never checked in advance.
 */

/** How long a linked address may be missing in Linear before it is a gap: its git integration's time. */
export const LINK_DELAY_MS = 10 * 60_000

/** What a gap is told by in a team: its states and its start state. */
export type TeamFlow = Pick<Team, "states" | "startState">

/** A linked end that is work on the issue: neither another issue nor the folder it is in. */
const isWorkEnd = (end: LinkedEnd): boolean =>
  end.target.ref.kind !== ISSUE_KIND && end.relation !== CORE_RELATIONS.in

/** How an end shows as evidence: produced by a run on the issue, linked, or guessed. */
const endEvidenceOf = (issue: Pick<Issue, "key">, end: LinkedEnd): TextValue =>
  end.certainty === "guessed"
    ? M.text("gap.evidence.guessed", { target: end.target.label })
    : end.relation === CORE_RELATIONS.produced
      ? M.text("gap.evidence.produced", { key: issue.key })
      : M.text("gap.evidence.linked", { target: end.target.label })

/** An address as Linear keeps it, to compare: without a trailing slash. */
const addressOf = (url: string): string => url.trim().replace(/\/+$/, "")

/** The evidence of work on `issue`: certain first (a run, a certain end), else a guess. */
const startEvidenceOf = (
  issue: Pick<Issue, "key">,
  work: Work,
): { readonly evidence: TextValue; readonly certain: boolean } | null => {
  if (work.sessions.length > 0) return { evidence: M.text("gap.evidence.session"), certain: true }
  if (work.activity !== null) return { evidence: M.text("gap.evidence.run"), certain: true }
  const ends = work.ends.filter(isWorkEnd)
  const end = ends.find((one) => one.certainty === "certain") ?? ends[0]
  if (end !== undefined) {
    return { evidence: endEvidenceOf(issue, end), certain: end.certainty === "certain" }
  }
  if (work.branch !== null) {
    return { evidence: M.text("gap.evidence.branch", { branch: work.branch }), certain: false }
  }
  return null
}

/**
 * The linked address Linear does not hold, whatever how long it has been missing: certain ends
 * first. `null` when every one is attached. What the server times (`seenSince`) is this one.
 */
export const missingLinkOf = (
  issue: Pick<Issue, "key" | "attachments">,
  work: Work,
): {
  readonly url: string
  readonly title: string
  readonly evidence: TextValue
  readonly certain: boolean
} | null => {
  const held = new Set(issue.attachments.map((one) => addressOf(one.url)))
  const missing = work.ends.filter(
    (end) => isWorkEnd(end) && end.target.url !== null && !held.has(addressOf(end.target.url)),
  )
  const end = missing.find((one) => one.certainty === "certain") ?? missing[0]
  if (end === undefined || end.target.url === null) return null
  const title =
    end.target.title === "" ? end.target.label : `${end.target.label} ${end.target.title}`
  return {
    url: end.target.url,
    title,
    evidence: endEvidenceOf(issue, end),
    certain: end.certainty === "certain",
  }
}

/**
 * The gap of `issue`, at most one, `start` before `link`. `start`: a run on it, or a linked
 * worktree or merge request, while Linear says triage, backlog or unstarted: its team's start
 * state, and me when nobody has it. `link`: a linked address missing among its attachments since
 * `seenSince`, for 10 minutes at least (`null`: not seen missing yet). A gap I ignored
 * (`ignored`) is silent, and the other one may show: an ignored `start` never hides a `link`. Pure.
 */
export const gapOf = (
  issue: Pick<Issue, "key" | "state" | "assignee" | "attachments">,
  work: Work,
  team: TeamFlow | null,
  seenSince: number | null,
  now: number,
  ignored: (gap: Gap) => boolean = () => false,
): Gap | null => {
  if (NOT_STARTED_TYPES.includes(issue.state.type)) {
    const move = startMoveOf(issue, team)
    const evidence = startEvidenceOf(issue, work)
    if (move !== null && evidence !== null) {
      const start: Gap = {
        kind: "start",
        to: move.to,
        assignMe: move.assignMe,
        attach: null,
        ...evidence,
      }
      if (!ignored(start)) return start
    }
  }
  const link = missingLinkOf(issue, work)
  if (link === null || seenSince === null || now - seenSince < LINK_DELAY_MS) return null
  const gap: Gap = {
    kind: "link",
    to: null,
    assignMe: false,
    attach: { url: link.url, title: link.title },
    evidence: link.evidence,
    certain: link.certain,
  }
  return ignored(gap) ? null : gap
}

/** What a gap proposes, as `ignored.json` names it: a state's id, or an address. */
export const gapToOf = (gap: Pick<Gap, "kind" | "to" | "attach">): string =>
  gap.kind === "start" ? (gap.to?.id ?? "") : (gap.attach?.url ?? "")

/** A gap I ignored: silent as long as it stays the same (the same kind, to the same place). */
export const IgnoredGap = Schema.Struct({
  /** The issue's id. */
  id: Schema.String,
  kind: Schema.Literals(GAP_IDS),
  /** A state's id for `start`, an address for `link`. */
  to: Schema.String,
})
export type IgnoredGap = typeof IgnoredGap.Type

export const IgnoredFile = Schema.Struct({
  version: Schema.Literal(1),
  items: Schema.Array(IgnoredGap),
})
export type IgnoredFile = typeof IgnoredFile.Type

export const EMPTY_IGNORED: IgnoredFile = { version: 1, items: [] }

/** Whether I ignored the gap `gap` of the issue `id`. */
export const isIgnored = (
  ignored: ReadonlyArray<IgnoredGap>,
  id: string,
  gap: Pick<Gap, "kind" | "to" | "attach">,
): boolean => {
  const to = gapToOf(gap)
  return ignored.some((one) => one.id === id && one.kind === gap.kind && one.to === to)
}
