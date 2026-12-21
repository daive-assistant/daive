import { useSyncExternalStore } from "react"
import type { FramePlace } from "../model/frames.ts"

/**
 * The places of VS Code on the page and the frames above them, as the page holds them (one per
 * page, never on the server): where each frame shows (`EditorPlace`), when a place left, whether
 * the document is hidden, which frames have loaded. `EditorLayer` reads it to place the frames;
 * the side's `focus` reads it to give the focus to the frame shown.
 */

interface Place {
  readonly folder: string
  readonly element: HTMLElement
}

const places = new Map<number, Place>()
const leftAt = new Map<string, number>()
const frames = new Map<string, HTMLIFrameElement>()
const loaded = new Set<string>()
/** The folders whose frame loaded once on this page: shown again, it is a reconnection. */
const loadedOnce = new Set<string>()
/** The sides of VS Code on the page: where the focus goes when no frame shows yet. */
const sides = new Set<HTMLElement>()
const listeners = new Set<() => void>()
const state = { version: 0, hiddenSince: null as number | null, next: 0 }

const changed = () => {
  state.version++
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** A number that changes with whatever this store holds: what a component re-renders on. */
export const usePlacesVersion = (): number => useSyncExternalStore(subscribe, () => state.version)

/** Puts a place of `folder` on the page; the returned function takes it away. */
export const registerPlace = (folder: string, element: HTMLElement): (() => void) => {
  const id = ++state.next
  places.set(id, { folder, element })
  leftAt.delete(folder)
  changed()
  return () => {
    places.delete(id)
    if (![...places.values()].some((place) => place.folder === folder)) {
      leftAt.set(folder, Date.now())
    }
    changed()
  }
}

/** The element a frame of `folder` shows over now: its latest place, `null` without one. */
export const placeOf = (folder: string): HTMLElement | null =>
  [...places.values()].filter((place) => place.folder === folder).at(-1)?.element ?? null

/** Every folder with a frame to think of: on the page now, or left at some time. */
export const framePlaces = (): ReadonlyArray<FramePlace> => {
  const seen = new Set([...places.values()].map((place) => place.folder))
  return [
    ...[...seen].map((folder) => ({ folder, leftAt: null })),
    ...[...leftAt]
      .filter(([folder]) => !seen.has(folder))
      .map(([folder, at]) => ({ folder, leftAt: at })),
  ]
}

/** Since when the document is hidden, `null` while it shows. */
export const hiddenSince = (): number | null => state.hiddenSince

/** The document was hidden (`at`), or shows again (`null`). */
export const setHidden = (at: number | null) => {
  if (state.hiddenSince === at) return
  state.hiddenSince = at
  changed()
}

/** The frame of `folder` is mounted (`element`) or gone (`null`). */
export const setFrame = (folder: string, element: HTMLIFrameElement | null) => {
  if (element === null) {
    frames.delete(folder)
    loaded.delete(folder)
  } else frames.set(folder, element)
  changed()
}

/** The frame of `folder` loaded its page. */
export const setLoaded = (folder: string) => {
  loaded.add(folder)
  loadedOnce.add(folder)
  changed()
}

/** How the frame of `folder` is now: not there, loading (again, after it had), or loaded. */
export const frameStateOf = (folder: string): "none" | "loading" | "reconnecting" | "loaded" =>
  loaded.has(folder)
    ? "loaded"
    : frames.has(folder)
      ? loadedOnce.has(folder)
        ? "reconnecting"
        : "loading"
      : loadedOnce.has(folder)
        ? "reconnecting"
        : "none"

/** A side of VS Code is on the page (`element`, focusable); the returned function takes it away. */
export const registerSide = (element: HTMLElement): (() => void) => {
  sides.add(element)
  return () => sides.delete(element)
}

/** Gives the focus to the frame of `folder`; whether it could. */
export const focusFrame = (folder: string): boolean => {
  const frame = frames.get(folder)
  if (frame === undefined || placeOf(folder) === null) return false
  frame.focus()
  frame.contentWindow?.focus()
  return true
}

/**
 * The side's `focus`: the focus to the frame shown on the page, else to the side itself (a state
 * shows there); `false` when no side of VS Code is on the page.
 */
export const focusShown = (): boolean => {
  const shown = [...places.values()].at(-1)
  if (shown !== undefined && focusFrame(shown.folder)) return true
  const side = [...sides].at(-1)
  if (side === undefined) return false
  side.focus()
  return true
}

/** Whether `element` is one of the frames: the page lost the focus to it. */
export const isFrame = (element: Element | null): boolean =>
  element !== null && [...frames.values()].some((frame) => frame === element)
