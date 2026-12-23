/** What the page area of the panel receives, as inputs for the page. Pure. */

import type { PanelInput } from "../../shared/index.ts"

export interface Modified {
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly shiftKey: boolean
}

const modifiersOf = (event: Modified): number =>
  (event.altKey ? 1 : 0) +
  (event.ctrlKey ? 2 : 0) +
  (event.metaKey ? 4 : 0) +
  (event.shiftKey ? 8 : 0)

/** `⌥B` is Daive's, by its place on the keyboard: it leaves the page. */
export const leaves = (event: Modified & { readonly code: string }): boolean =>
  event.altKey && event.code === "KeyB"

/** Left to the browser, whose paste event then gives the text. */
export const pastes = (event: Modified & { readonly code: string }): boolean =>
  (event.ctrlKey || event.metaKey) && event.code === "KeyV"

export const keyInput = (
  type: "down" | "up",
  event: Modified & { readonly key: string; readonly code: string },
): PanelInput => {
  const command = event.ctrlKey || event.metaKey
  const text =
    event.key === "Enter" ? "\r" : [...event.key].length === 1 && !command ? event.key : ""
  return {
    _tag: "Key",
    type,
    key: event.key,
    code: event.code,
    text,
    modifiers: modifiersOf(event),
  }
}

/** A pasted text, typed key by key: a command would repeat it to every client of the stream. */
export const pastedInputs = (text: string): ReadonlyArray<PanelInput> =>
  [...text.slice(0, 1000)].flatMap((char) => {
    const key = char === "\n" ? "Enter" : char
    const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }
    return [
      keyInput("down", { ...none, key, code: "" }),
      keyInput("up", { ...none, key, code: "" }),
    ]
  })

const BUTTONS = ["left", "middle", "right"] as const

export const mouseInput = (
  type: "down" | "up" | "move" | "wheel",
  event: Modified & {
    readonly clientX: number
    readonly clientY: number
    readonly button: number
    readonly buttons: number
    readonly detail: number
    readonly deltaX?: number
    readonly deltaY?: number
  },
  /** Where the picture is on screen, and its size in page pixels. */
  shown: { readonly left: number; readonly top: number; readonly width: number },
  page: { readonly width: number },
): PanelInput => {
  const scale = shown.width === 0 ? 1 : page.width / shown.width
  const pressed = type === "down" || type === "up" || (type === "move" && event.buttons === 1)
  return {
    _tag: "Mouse",
    type,
    x: Math.round((event.clientX - shown.left) * scale),
    y: Math.round((event.clientY - shown.top) * scale),
    button: pressed ? (BUTTONS[event.button] ?? "left") : "none",
    clicks: type === "down" || type === "up" ? Math.max(1, event.detail) : 0,
    dx: Math.round(event.deltaX ?? 0),
    dy: Math.round(event.deltaY ?? 0),
    modifiers: modifiersOf(event),
  }
}

/** What waits to leave, with `next`: of two moves in a row, only the last matters. */
export const queued = (
  waiting: ReadonlyArray<PanelInput>,
  next: ReadonlyArray<PanelInput>,
): ReadonlyArray<PanelInput> => {
  const isMove = (input: PanelInput | undefined) => input?._tag === "Mouse" && input.type === "move"
  const all = [...waiting]
  for (const input of next) {
    if (isMove(input) && isMove(all.at(-1))) all.pop()
    all.push(input)
  }
  return all
}
