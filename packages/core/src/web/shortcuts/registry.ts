import type { HeldKey, ShortcutSpec } from "@daive/sdk/web"
import {
  type Binding,
  endsHold,
  type Hold,
  heldModifiersOf,
  modifiersOf,
  type Pending,
  parseKeys,
  pressKey,
} from "./model/keys.ts"

/**
 * The one registry of shortcuts: what the core, the pages (`useShortcut`) and the plugins
 * (`defineWebPlugin(plugin, { shortcuts })`) register while they are mounted. The `?` sheet lists it; one listener on `window` runs it.
 */
const registered = new Set<ShortcutSpec>()
const listeners = new Set<() => void>()
let snapshot: ReadonlyArray<ShortcutSpec> = []

/** The press of a shortcut with `onRelease` under way, until it ends: one at a time. */
interface Pressed extends Hold {
  readonly spec: ShortcutSpec
  readonly at: number
  used: boolean
  clicked: boolean
}
let pressed: Pressed | null = null

const now = () => (typeof performance === "undefined" ? Date.now() : performance.now())

/** Ends the press under way, if any: its `onRelease` runs once. */
const release = (lost: boolean) => {
  const ended = pressed
  if (ended === null) return
  pressed = null
  const held: HeldKey = {
    heldMs: Math.max(0, now() - ended.at),
    lost,
    used: ended.used,
    clicked: ended.clicked,
  }
  ended.spec.onRelease?.(held)
}

const changed = () => {
  snapshot = [...registered]
  for (const listener of listeners) listener()
}

/** Adds `spec` until the returned function is called (the host's `registerShortcut`). */
export const registerShortcut = (spec: ShortcutSpec): (() => void) => {
  registered.add(spec)
  changed()
  return () => {
    if (!registered.delete(spec)) return
    // A press of a shortcut that leaves ends there, lost.
    if (pressed?.spec === spec) release(true)
    changed()
  }
}

/** What is registered now; the same array until something changes (`useSyncExternalStore`). */
export const registeredShortcuts = (): ReadonlyArray<ShortcutSpec> => snapshot

export const subscribeShortcuts = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Whether a key typed in `target` is text being written, not a shortcut. */
const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
    target.closest("[role=combobox], [role=textbox]") !== null)

/** Whether `target` is inside a dialog over the page: the palette, a confirmation, a menu. */
const isInDialog = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest("[role=dialog], [role=alertdialog], [role=menu], [role=listbox]") !== null

const isMac = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** Every binding of what is registered, by the index of its spec. */
const bindingsOf = (specs: ReadonlyArray<ShortcutSpec>): ReadonlyArray<Binding> =>
  specs.flatMap((spec, index) =>
    spec.keys.map((keys) => ({ id: String(index), keys: parseKeys(keys), hold: spec.hold })),
  )

/**
 * Runs the registered shortcut each key press completes, and tells a shortcut with `onRelease`
 * when its press ends: its key or one of its modifiers comes up, or the press is lost (the window
 * loses the focus, the page is hidden, the shortcut is removed). Returns the stop function.
 */
export const listenToShortcuts = (): (() => void) => {
  let pending: Pending = null
  const onKeyDown = (event: KeyboardEvent) => {
    if (pressed !== null) {
      // The held key repeating is no other key; anything else is, whoever handles it.
      if (event.code === pressed.code) {
        if (event.repeat && !event.defaultPrevented) event.preventDefault()
        return
      }
      pressed.used = true
    }
    if (event.defaultPrevented || event.isComposing) return
    // A page's own key wins on its page (the Sessions list's `n`), the app's everywhere else.
    const specs = registeredShortcuts().toSorted(
      (a, b) => Number(a.scope === "global") - Number(b.scope === "global"),
    )
    const result = pressKey(bindingsOf(specs), pending, {
      key: event.key,
      code: event.code,
      ...modifiersOf(event, isMac()),
      inField: isTyping(event.target),
      inDialog: isInDialog(event.target),
      at: event.timeStamp,
    })
    pending = result.pending
    if (result.match === null) return
    const spec = specs[Number(result.match.id)]
    if (spec === undefined) return
    event.preventDefault()
    // A key held down repeats: a shortcut that waits for its end runs once (`]` held still walks).
    if (event.repeat && spec.onRelease !== undefined) return
    if (spec.onRelease !== undefined) {
      release(true)
      pressed = {
        spec,
        code: event.code,
        modifiers: heldModifiersOf(event),
        at: now(),
        used: false,
        clicked: false,
      }
    }
    spec.run()
  }
  const onKeyUp = (event: KeyboardEvent) => {
    if (pressed !== null && endsHold(pressed, event)) release(false)
  }
  const onPointerDown = () => {
    if (pressed !== null) pressed.clicked = true
  }
  const onBlur = () => release(true)
  const onVisibility = () => {
    if (document.visibilityState === "hidden") release(true)
  }
  window.addEventListener("keydown", onKeyDown)
  window.addEventListener("keyup", onKeyUp)
  window.addEventListener("pointerdown", onPointerDown, true)
  window.addEventListener("blur", onBlur)
  document.addEventListener("visibilitychange", onVisibility)
  return () => {
    window.removeEventListener("keydown", onKeyDown)
    window.removeEventListener("keyup", onKeyUp)
    window.removeEventListener("pointerdown", onPointerDown, true)
    window.removeEventListener("blur", onBlur)
    document.removeEventListener("visibilitychange", onVisibility)
    release(true)
  }
}
