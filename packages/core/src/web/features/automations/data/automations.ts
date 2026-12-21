import type { RuleSpec } from "@daive/sdk/contracts"
import { automationsAtom, DaiveClient, type NavBadge } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import { queueViewAtom } from "../../runs/index.ts"
import { approvalCountOf } from "../model/rules.ts"

/**
 * Every rule (mine and the plugins') and the latest firings of the engine (`WatchAutomations`),
 * followed live: the SDK's, one subscription for the page, its editor, the sidebar's badge and
 * the plugins' `AloneSwitch`.
 */
export { automationsAtom }

/** My yes to a rule starting alone, on what I saw (`seenOf` of its sight). */
export const allowAloneAtom = DaiveClient.mutation("AllowAlone")

/** Saves a rule of mine (owner `core`), new or over the one of its id. */
export const saveRuleAtom = DaiveClient.mutation("SaveRule")

/** A rule, whoever owns it, starts as a dry run again ("Dry run again", the Undo of Go live). */
export const dryRunRuleAtom = DaiveClient.mutation("DryRunRule")

/**
 * What a rule as I write it would have done these last 7 days (`ListBacktest`), by its spec as
 * JSON: one replay per version of what I typed.
 */
export const backtestAtom = Atom.family((spec: string) =>
  DaiveClient.query("ListBacktest", { spec: JSON.parse(spec) as RuleSpec }),
)

/** A dry run of a saved rule on an event kept ("Dry run on this"), mine. */
export const dryRunOnAtom = DaiveClient.mutation("DryRunOn")

/** Removes a rule of mine; the runs it left in the queue are cancelled with it. */
export const deleteRuleAtom = DaiveClient.mutation("DeleteRule")

/**
 * How many runs started alone wait for my go-ahead in the queue (`approvalCountOf`); `null` until
 * the queue is read.
 */
export const approvalCountAtom = Atom.make((get): number | null => {
  const view = get(queueViewAtom)
  return view === null ? null : approvalCountOf(view.state.runs)
})

/** The badge of Automations in the sidebar: how many of their runs wait for my go-ahead. */
export const waitingBadgeAtom = Atom.make((get): NavBadge | null => {
  const count = get(approvalCountAtom) ?? 0
  return count === 0 ? null : { count, tone: "waiting" }
})
