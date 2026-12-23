import { WORKSPACE_KIND } from "@daive/sdk/contracts"
import { type LaunchInput, NEW_SESSION } from "@daive/sdk/web"
import { useSyncExternalStore } from "react"

/** The launch the dialog shows, or `null` when it is closed. One dialog for the app. */
let current: LaunchInput | null = null
const listeners = new Set<() => void>()

const set = (next: LaunchInput | null) => {
  current = next
  for (const listener of listeners) listener()
}

/** Told each run launched while a surface shows them in place; `null`: a launch opens its page. */
let surface: ((run: string) => void) | null = null

/**
 * While `told` is there (until the returned function is called), a launch that does not say where
 * it goes stays on the page, which shows the run itself: a space of the Focus mode, whatever
 * button of whichever plugin opened the dialog.
 */
export const showLaunchesHere = (told: (run: string) => void): (() => void) => {
  surface = told
  return () => {
    if (surface === told) surface = null
  }
}

/** `Host.launch`: opens the launch dialog on these targets (and subject, and prefill). */
export const launch = (input: LaunchInput): void =>
  set(
    surface === null || input.after !== undefined || input.onLaunched !== undefined
      ? input
      : { ...input, after: "stay", onLaunched: surface },
  )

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
