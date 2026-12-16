import type { ReactNode } from "react"
import type { LucideIcon, Tone } from "../types.ts"

export interface ToastInput {
  /** The same key replaces the toast instead of adding one (a notice repeated). */
  readonly key?: string | undefined
  readonly tone?: Tone | undefined
  readonly icon?: LucideIcon | undefined
  readonly title: ReactNode
  /** One action, "Cancel" after an archive. */
  readonly action?: { readonly label: ReactNode; readonly onClick: () => void } | undefined
  /** A click on the toast opens this address. */
  readonly href?: string | undefined
  /** How long it stays (default 10 s); the countdown pauses on hover, focus and hidden tab. */
  readonly durationMs?: number | undefined
  /**
   * The whole body, drawn by the caller (a notification's card): the frame keeps its ×, its
   * countdown and its pauses; `title` stays its plain name.
   */
  readonly content?: ReactNode
}

export interface ShownToast extends ToastInput {
  readonly key: string
  /** Bumped when a toast with the same key comes again: its countdown restarts. */
  readonly version: number
}

/** At most four on screen; the oldest leaves first. */
export const MAX_TOASTS = 4
export const DEFAULT_DURATION_MS = 10_000

type Listener = () => void

/**
 * The toasts on screen, outside React so that any code can call `toast()`: one store per page,
 * which is why the app and the plugins must share this module (Vite `dedupe`).
 */
const store = {
  toasts: [] as ReadonlyArray<ShownToast>,
  listeners: new Set<Listener>(),
  next: 0,
}

const emit = () => {
  for (const listener of store.listeners) listener()
}

/** Shows a toast and returns its key. */
export const toast = (input: ToastInput): string => {
  const key = input.key ?? `toast-${++store.next}`
  const previous = store.toasts.find((shown) => shown.key === key)
  const shown: ShownToast = { ...input, key, version: (previous?.version ?? 0) + 1 }
  const others = store.toasts.filter((existing) => existing.key !== key)
  store.toasts = [...others, shown].slice(-MAX_TOASTS)
  emit()
  return key
}

export const dismissToast = (key: string): void => {
  const remaining = store.toasts.filter((shown) => shown.key !== key)
  if (remaining.length === store.toasts.length) return
  store.toasts = remaining
  emit()
}

export const subscribeToasts = (listener: Listener): (() => void) => {
  store.listeners.add(listener)
  return () => store.listeners.delete(listener)
}

export const shownToasts = (): ReadonlyArray<ShownToast> => store.toasts
