/**
 * How a key combination such as `Mod+Shift+K` shows on this platform: one glyph per key (`⌘ ⇧ K`
 * on a Mac, `Ctrl Shift K` elsewhere) and the message that spells each key for a screen reader.
 */

export type KeyName =
  | "keyMod"
  | "keyCtrl"
  | "keyAlt"
  | "keyOption"
  | "keyShift"
  | "keyEnter"
  | "keyEscape"
  | "keyBackspace"
  | "keyTab"
  | "keySpace"
  | "keyUp"
  | "keyDown"
  | "keyLeft"
  | "keyRight"
  | "keyRightCommand"
  | "keyRightMeta"
  | "keyRightCtrl"
  | "keyRightOption"
  | "keyRightAlt"

export interface KeyPart {
  /** What the key cap shows. */
  readonly glyph: string
  /** The message that names the key, or `null` when the glyph reads as itself (`K`, `/`). */
  readonly name: KeyName | null
}

const NAMED: Readonly<
  Record<string, { mac: string; other: string; name: KeyName; macName?: KeyName }>
> = {
  mod: { mac: "⌘", other: "Ctrl", name: "keyMod" },
  cmd: { mac: "⌘", other: "Ctrl", name: "keyMod" },
  ctrl: { mac: "⌃", other: "Ctrl", name: "keyCtrl" },
  alt: { mac: "⌥", other: "Alt", name: "keyAlt" },
  option: { mac: "⌥", other: "Alt", name: "keyAlt" },
  shift: { mac: "⇧", other: "Shift", name: "keyShift" },
  enter: { mac: "↵", other: "↵", name: "keyEnter" },
  return: { mac: "↵", other: "↵", name: "keyEnter" },
  escape: { mac: "Esc", other: "Esc", name: "keyEscape" },
  esc: { mac: "Esc", other: "Esc", name: "keyEscape" },
  backspace: { mac: "⌫", other: "⌫", name: "keyBackspace" },
  tab: { mac: "⇥", other: "Tab", name: "keyTab" },
  space: { mac: "Space", other: "Space", name: "keySpace" },
  arrowup: { mac: "↑", other: "↑", name: "keyUp" },
  up: { mac: "↑", other: "↑", name: "keyUp" },
  arrowdown: { mac: "↓", other: "↓", name: "keyDown" },
  down: { mac: "↓", other: "↓", name: "keyDown" },
  arrowleft: { mac: "←", other: "←", name: "keyLeft" },
  left: { mac: "←", other: "←", name: "keyLeft" },
  arrowright: { mac: "→", other: "→", name: "keyRight" },
  right: { mac: "→", other: "→", name: "keyRight" },
  // The right-hand modifiers, a key held alone (`right-alt`).
  "right-meta": {
    mac: "Right ⌘",
    other: "Right Meta",
    name: "keyRightMeta",
    macName: "keyRightCommand",
  },
  "right-ctrl": { mac: "Right ⌃", other: "Right Ctrl", name: "keyRightCtrl" },
  "right-alt": {
    mac: "Right ⌥",
    other: "Right Alt",
    name: "keyRightAlt",
    macName: "keyRightOption",
  },
}

/** `Mod+Enter` → its parts; a trailing `+` (as in `Mod++`) is the plus key itself. */
export const keyParts = (keys: string, mac: boolean): ReadonlyArray<KeyPart> => {
  const tokens = keys.endsWith("++")
    ? [...keys.slice(0, -2).split("+"), "+"]
    : keys === "+"
      ? ["+"]
      : keys.split("+")
  return tokens
    .filter((token) => token !== "")
    .map((token) => {
      const named = NAMED[token.toLowerCase()]
      if (named === undefined) {
        return { glyph: token.length === 1 ? token.toUpperCase() : token, name: null }
      }
      const name = !mac
        ? named.name
        : named.name === "keyAlt"
          ? "keyOption"
          : (named.macName ?? named.name)
      return { glyph: mac ? named.mac : named.other, name: mac ? name : swapMod(name) }
    })
}

/** `Mod` is Control off a Mac: its spoken name follows. */
const swapMod = (name: KeyName): KeyName => (name === "keyMod" ? "keyCtrl" : name)
