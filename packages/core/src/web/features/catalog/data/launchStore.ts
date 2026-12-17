import { WORKSPACE_KIND } from "@daive/sdk/contracts"
import type { LaunchInput } from "@daive/sdk/web"
import { useSyncExternalStore } from "react"
import { NEW_SESSION } from "../model/launchModel.ts"

/** The launch the dialog shows, or `null` when it is closed. One dialog for the app. */
let current: LaunchInput | null = null
const listeners = new Set<() => void>()

const set = (next: LaunchInput | null) => {
  current = next
  for (const listener of listeners) listener()
}

/** `Host.launch`: opens the launch dialog on these targets (and subject, and prefill). */
export const launch = (input: LaunchInput): void => set(input)

/**
 * "New session": the launch dialog of the core's session, on `workspace`, or picking one (the
 * last used first) when there is none.
 */
export const newSession = (workspace?: string | null): void =>
  launch({
    targets:
      workspace === undefined || workspace === null
        ? []
        : [{ kind: WORKSPACE_KIND, id: workspace }],
    subject: NEW_SESSION,
  })

/** Closes the dialog. */
export const closeLaunch = (): void => set(null)

export const useLaunchInput = (): LaunchInput | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current,
  )
