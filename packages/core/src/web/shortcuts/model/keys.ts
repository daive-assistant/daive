/**
 * The keys of the shortcuts: how a binding is written (`mod+k`, `?`, `g s`), which binding a key
 * press completes, and which bindings collide. Pure: no DOM, so that it can be tested.
 */

/** One key and its modifiers. `mod` is ⌘ on macOS and Ctrl elsewhere. */
export interface Chord {
  readonly key: string
  readonly mod: boolean
  readonly alt: boolean
  /**
   * Only for named keys (`shift+enter`) and letters (`shift+r` is not `r`): a printed key such as
   * `?` already says its Shift.
   */
  readonly shift: boolean
}

/**
 * The physical keys a binding may name, by the `code` of the event, whatever the layout: the top
 * row's digits and the keypad's alike, F8, and the right-hand modifiers.
 */
const PHYSICAL: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => [
      [`Digit${n}`, `digit${n}`],
      [`Numpad${n}`, `digit${n}`],
    ]),
  ),
  F8: "f8",
  MetaRight: "right-meta",
  OSRight: "right-meta",
  ControlRight: "right-ctrl",
  AltRight: "right-alt",
}

/** The physical modifiers: bound alone, and only with `hold`. */
const PHYSICAL_MODIFIERS: ReadonlySet<string> = new Set(["right-meta", "right-ctrl", "right-alt"])

/** The `key` of the events of the modifiers themselves. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Shift",
  "Control",
  "Meta",
  "Alt",
  "AltGraph",
  "OS",
])

/** The physical name of the key of `code` (`digit1`), `null` for a key bound by what it types. */
export const physicalOf = (code: string | undefined): string | null =>
  code === undefined ? null : (PHYSICAL[code] ?? null)

/** Whether `key` is a letter, which Shift changes: `r` and `shift+r` are two keys. */
const hasCase = (key: string): boolean =>
  key.length === 1 && key.toLowerCase() !== key.toUpperCase()

/** Whether Shift counts in a chord on `key`: a named key or a letter, never a printed sign. */
const shiftCounts = (key: string): boolean => key.length > 1 || hasCase(key)

/** A binding: one chord (`mod+k`), or a sequence of two (`g s`). */
export type Keys = ReadonlyArray<Chord>

/** How long the second key of a sequence may wait for, e.g. the `s` of `g s`. */
export const SEQUENCE_MS = 1500

/** `K` and `k` alike (Caps Lock), `Enter` and `enter` too. */
const keyOf = (key: string): string => key.toLowerCase()

/** `mod+k` → one chord; `g s` → two. `shift` is not a modifier of its own: `?` is the key. */
export const parseKeys = (keys: string): Keys =>
  keys
    .trim()
    .split(/\s+/)
    .filter((part) => part !== "")
    .map((part): Chord => {
      // A trailing `+` (as in `mod++`) is the plus key itself.
      const tokens =
        part.length > 1 && part.endsWith("++")
          ? [...part.slice(0, -2).split("+"), "+"]
          : part === "+"
            ? ["+"]
            : part.split("+")
      const key = tokens.at(-1) ?? ""
      const modifiers = tokens.slice(0, -1).map((token) => token.toLowerCase())
      return {
        key: keyOf(key),
        mod: modifiers.includes("mod") || modifiers.includes("cmd") || modifiers.includes("ctrl"),
        alt: modifiers.includes("alt") || modifiers.includes("option"),
        shift: modifiers.includes("shift") && shiftCounts(keyOf(key)),
      }
    })

/** How a physical key shows on its cap: `1`, `F8`, `right-alt`. */
const capOf = (key: string): string => {
  const digit = /^digit([1-9])$/.exec(key)
  if (digit !== null) return digit[1] ?? key
  if (key === "f8") return "F8"
  // `KeyCombo` draws them for its platform: `Right ⌥`.
  if (PHYSICAL_MODIFIERS.has(key)) return key
  return key.length === 1 ? key.toUpperCase() : `${key.charAt(0).toUpperCase()}${key.slice(1)}`
}

/** One chord as `KeyCombo` of the components reads it: `Mod+K`, `?`, `right-alt`. */
export const comboOf = (chord: Chord): string =>
  [
    ...(chord.mod ? ["Mod"] : []),
    ...(chord.alt ? ["Alt"] : []),
    ...(chord.shift ? ["Shift"] : []),
    capOf(chord.key),
  ].join("+")

/** A binding as the `?` sheet shows it: one combo, or the combos of a sequence. */
export const displayOf = (keys: string): string | ReadonlyArray<string> => {
  const chords = parseKeys(keys)
  return chords.length === 1 && chords[0] !== undefined ? comboOf(chords[0]) : chords.map(comboOf)
}

const sameChord = (a: Chord, b: Chord): boolean =>
  a.key === b.key && a.mod === b.mod && a.alt === b.alt && a.shift === b.shift

/** A binding of a shortcut, as the listener matches it. */
export interface Binding {
  readonly id: string
  readonly keys: Keys
  /** A key held (`ShortcutSpec.hold`): it works in a field too, and may be a modifier alone. */
  readonly hold?: boolean | undefined
}

/** A key pressed, as the listener reads it. */
export interface KeyPress {
  /** The `key` of the event, e.g. `g`, `?` or `Enter`. */
  readonly key: string
  /** The `code` of the event, the physical key (`Digit1`, `AltRight`). */
  readonly code?: string | undefined
  readonly mod: boolean
  readonly alt: boolean
  readonly shift: boolean
  /** In a text field, a `contenteditable` or a select. */
  readonly inField: boolean
  /** Inside a dialog over the page (the palette included). */
  readonly inDialog: boolean
  readonly at: number
}

/** What the listener reads of a keyboard event. */
export interface KeyEventLike {
  readonly key: string
  readonly code: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
}

/**
 * The modifiers held with `event`, without the one it is (Alt is not "with Alt" on its own
 * press), and `mod` as ⌘ on macOS and Ctrl elsewhere; the other one of them counts as Alt.
 */
export const modifiersOf = (
  event: KeyEventLike,
  mac: boolean,
): { readonly mod: boolean; readonly alt: boolean; readonly shift: boolean } => {
  const own = event.code.replace(/(Left|Right)$/, "")
  const meta = event.metaKey && own !== "Meta" && own !== "OS"
  const ctrl = event.ctrlKey && own !== "Control"
  const alt = event.altKey && own !== "Alt"
  const shift = event.shiftKey && own !== "Shift"
  return { mod: mac ? meta : ctrl, alt: alt || (mac ? ctrl : meta), shift }
}

/** The first key of a sequence typed, and when; `null` when none waits for its second key. */
export type Pending = { readonly chord: Chord; readonly at: number } | null

/** Whether a binding names a modifier alone, which only `hold` may bind. */
const isModifierAlone = (keys: Keys): boolean =>
  keys.length === 1 && keys[0] !== undefined && PHYSICAL_MODIFIERS.has(keys[0].key)

/**
 * The binding `press` completes, and the key that now waits for its second one:
 * - never inside a dialog;
 * - a held key (`hold`) works in fields too; a modifier alone is bound only this way, by its
 *   physical name;
 * - a chord with `mod` works in fields too (`mod+k` types nothing);
 * - a plain key never in a field, never with Alt;
 * - a physical name (`digit1`, `f8`) matches the key whatever it types;
 * - a key that does not complete the pending sequence drops it and counts as itself.
 */
export const pressKey = (
  bindings: ReadonlyArray<Binding>,
  pending: Pending,
  press: KeyPress,
): { readonly pending: Pending; readonly match: Binding | null } => {
  const key = keyOf(press.key)
  const chord: Chord = {
    key,
    mod: press.mod,
    alt: press.alt,
    shift: press.shift && shiftCounts(key),
  }
  const physical = physicalOf(press.code)
  const physicalChord: Chord | null =
    physical === null ? null : { key: physical, mod: press.mod, alt: press.alt, shift: press.shift }
  const is = (bound: Chord | undefined): boolean =>
    bound !== undefined &&
    (sameChord(bound, chord) || (physicalChord !== null && sameChord(bound, physicalChord)))
  const one = ({ keys }: Binding): boolean => keys.length === 1 && is(keys[0])
  if (press.inDialog) return { pending: null, match: null }
  const held = bindings.find((binding) => binding.hold === true && one(binding))
  if (held !== undefined) return { pending: null, match: held }
  // A modifier on its own is no key of a shortcut that is not held: the sequence still waits.
  if (MODIFIER_KEYS.has(press.key)) return { pending, match: null }
  const pressed = bindings.filter(
    (binding) => binding.hold !== true && !isModifierAlone(binding.keys),
  )
  if (chord.mod || chord.alt) {
    return { pending: null, match: pressed.find(one) ?? null }
  }
  if (press.inField) return { pending: null, match: null }
  if (pending !== null && press.at - pending.at <= SEQUENCE_MS) {
    const completed = pressed.find(
      ({ keys }) =>
        keys.length === 2 &&
        keys[0] !== undefined &&
        sameChord(keys[0], pending.chord) &&
        is(keys[1]),
    )
    if (completed !== undefined) return { pending: null, match: completed }
  }
  const single = pressed.find(one)
  if (single !== undefined) return { pending: null, match: single }
  const starts = pressed.some(({ keys }) => keys.length === 2 && is(keys[0]))
  return { pending: starts ? { chord, at: press.at } : null, match: null }
}

/** A press of a shortcut with `onRelease`, until it ends. */
export interface Hold {
  /** The physical key pressed (`KeyboardEvent.code`). */
  readonly code: string
  /** The modifiers held with it at the press, by `KeyboardEvent.key`: their release ends it too. */
  readonly modifiers: ReadonlyArray<string>
}

/** The modifiers held with `event`, by their `key`, without the one it is. */
export const heldModifiersOf = (event: KeyEventLike): ReadonlyArray<string> => {
  const own = event.code.replace(/(Left|Right)$/, "")
  return [
    ...(event.metaKey && own !== "Meta" && own !== "OS" ? ["Meta"] : []),
    ...(event.ctrlKey && own !== "Control" ? ["Control"] : []),
    ...(event.altKey && own !== "Alt" ? ["Alt"] : []),
    ...(event.shiftKey && own !== "Shift" ? ["Shift"] : []),
  ]
}

/**
 * Whether a key coming up ends `hold`: its own key, or one of the modifiers held with it (on
 * macOS, ⌘ held keeps the other keys from coming up).
 */
export const endsHold = (
  hold: Hold,
  up: { readonly key: string; readonly code: string },
): boolean => up.code === hold.code || hold.modifiers.includes(up.key)

/** Two bindings that cannot both work: the same keys, or one the first key of the other's sequence. */
export interface Conflict {
  readonly keys: string
  readonly ids: readonly [string, string]
}

const textOf = (keys: Keys): string => keys.map(comboOf).join(" ")

/**
 * The conflicts among `bindings` (a test asserts there are none among the global ones): two
 * bindings of different shortcuts on the same keys, or a single key that is also the start of a
 * sequence, which would then never be reached.
 */
export const conflictsOf = (bindings: ReadonlyArray<Binding>): ReadonlyArray<Conflict> => {
  const conflicts: Array<Conflict> = []
  bindings.forEach((a, index) => {
    for (const b of bindings.slice(index + 1)) {
      if (a.id === b.id) continue
      const same =
        a.keys.length === b.keys.length &&
        a.keys.every((chord, at) => {
          const other = b.keys[at]
          return other !== undefined && sameChord(chord, other)
        })
      const [short, long] = a.keys.length <= b.keys.length ? [a, b] : [b, a]
      const prefix =
        short.keys.length === 1 &&
        long.keys.length === 2 &&
        short.keys[0] !== undefined &&
        long.keys[0] !== undefined &&
        sameChord(short.keys[0], long.keys[0])
      if (same || prefix) conflicts.push({ keys: textOf(long.keys), ids: [a.id, b.id] })
    }
  })
  return conflicts
}
