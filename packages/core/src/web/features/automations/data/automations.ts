import { DaiveClient, type NavBadge, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { waitingCountOf } from "../model/rules.ts"

/**
 * Every rule (mine and the plugins') and the latest firings of the engine (`WatchAutomations`),
 * followed live: one subscription for the page, its editor and the sidebar's badge.
 */
export const automationsAtom = watchAtom(DaiveClient, "WatchAutomations", undefined).pipe(
  Atom.keepAlive,
)

/** Saves a rule of mine (owner `core`), new or over the one of its id. */
export const saveRuleAtom = DaiveClient.mutation("SaveRule")

/** Removes a rule of mine; its firings that wait are dismissed with it. */
export const deleteRuleAtom = DaiveClient.mutation("DeleteRule")

/** My go-ahead to a firing that waits: its rule launches on its event, as a launch of mine. */
export const runQueuedFiringAtom = DaiveClient.mutation("RunQueuedFiring")

/** Firings that wait, of any rule, no longer do: skipped, their note saying I dismissed them. */
export const dismissFiringsAtom = DaiveClient.mutation("DismissFirings")

/** The badge of Automations in the sidebar: how many launches wait for me; none when nothing does. */
export const waitingBadgeAtom = Atom.make((get): NavBadge | null => {
  const automations = get(automationsAtom)
  if (!AsyncResult.isSuccess(automations)) return null
  const count = waitingCountOf(automations.value.firings)
  return count === 0 ? null : { count, tone: "waiting" }
})
