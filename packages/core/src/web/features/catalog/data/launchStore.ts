import { WORKSPACE_KIND } from "@daive/sdk/contracts"
import {
  type LaunchInput,
  type LaunchNowInput,
  type LaunchOutcome,
  NEW_SESSION,
} from "@daive/sdk/web"
import { useSyncExternalStore } from "react"

/** The launch the dialog shows, or `null` when it is closed. One dialog for the app. */
let current: LaunchInput | null = null
const listeners = new Set<() => void>()

/** Told when the dialog shown closes or gives way to another; after a launch, it changes nothing. */
let closed: (() => void) | null = null

const tell = () => {
  for (const listener of listeners) listener()
}

const set = (next: LaunchInput | null, onClosed: (() => void) | null = null) => {
  const before = closed
  current = next
  closed = onClosed
  before?.()
  tell()
}

/** A launch asked by `launchNow`, until it is known how it went. */
export interface PendingLaunch {
  readonly id: number
  readonly input: LaunchInput
  /** Whether the dialog may ask me what is missing. */
  readonly ask: boolean
  /** Said once: what comes after is not heard. */
  readonly done: (outcome: LaunchOutcome) => void
}

let pending: ReadonlyArray<PendingLaunch> = []
let asked = 0

/** `Host.launchNow`: launches at once when nothing is missing, and says how it went. */
export const launchNow = ({ ask = true, ...input }: LaunchNowInput): Promise<LaunchOutcome> =>
  new Promise((resolve) => {
    const id = ++asked
    const done = (outcome: LaunchOutcome) => {
      pending = pending.filter((one) => one.id !== id)
      resolve(outcome)
      tell()
    }
    pending = [...pending, { id, input: { ...input, after: "stay" }, ask, done }]
    tell()
  })

/**
 * What a pending launch lacks is asked of me in the dialog: launched from there, or closed. It is
 * the dialog's from now on, and pending no more.
 */
export const askForLaunch = ({ id, input, done }: PendingLaunch): void => {
  pending = pending.filter((one) => one.id !== id)
  set({ ...input, onLaunched: (run) => done({ _tag: "Launched", run }) }, () =>
    done({ _tag: "NotLaunched" }),
  )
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

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useLaunchInput = (): LaunchInput | null =>
  useSyncExternalStore(subscribe, () => current)

export const usePendingLaunches = (): ReadonlyArray<PendingLaunch> =>
  useSyncExternalStore(subscribe, () => pending)
