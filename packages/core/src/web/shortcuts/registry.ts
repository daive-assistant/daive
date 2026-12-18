import type { ShortcutSpec } from "@daive/sdk/web"
import { type Binding, type Pending, parseKeys, pressKey } from "./model/keys.ts"

/**
 * The one registry of shortcuts: what the core, the pages (`useShortcut`) and the plugins
 * (`defineWebPlugin(plugin, { shortcuts })`) register while they are mounted. The `?` sheet lists it; one listener on `window` runs it.
 */
const registered = new Set<ShortcutSpec>()
const listeners = new Set<() => void>()
let snapshot: ReadonlyArray<ShortcutSpec> = []

const changed = () => {
  snapshot = [...registered]
  for (const listener of listeners) listener()
}

/** Adds `spec` until the returned function is called (the host's `registerShortcut`). */
export const registerShortcut = (spec: ShortcutSpec): (() => void) => {
  registered.add(spec)
  changed()
  return () => {
    if (registered.delete(spec)) changed()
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
    spec.keys.map((keys) => ({ id: String(index), keys: parseKeys(keys) })),
  )

/** Runs the registered shortcut each key press completes; returns the stop function. */
export const listenToShortcuts = (): (() => void) => {
  let pending: Pending = null
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return
    if (["Shift", "Control", "Meta", "Alt"].includes(event.key)) return
    const mac = isMac()
    // A page's own key wins on its page (the Sessions list's `n`), the app's everywhere else.
    const specs = registeredShortcuts().toSorted(
      (a, b) => Number(a.scope === "global") - Number(b.scope === "global"),
    )
    const result = pressKey(bindingsOf(specs), pending, {
      key: event.key,
      mod: mac ? event.metaKey : event.ctrlKey,
      // The other one of Ctrl and ⌘ is no shortcut of the app's: it counts as Alt.
      alt: event.altKey || (mac ? event.ctrlKey : event.metaKey),
      shift: event.shiftKey,
      inField: isTyping(event.target),
      inDialog: isInDialog(event.target),
      at: event.timeStamp,
    })
    pending = result.pending
    if (result.match === null) return
    const spec = specs[Number(result.match.id)]
    if (spec === undefined) return
    event.preventDefault()
    spec.run()
  }
  window.addEventListener("keydown", onKeyDown)
  return () => window.removeEventListener("keydown", onKeyDown)
}
