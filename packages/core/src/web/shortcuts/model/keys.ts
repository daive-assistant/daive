/**
 * The keys of the shortcuts: how a binding is written (`mod+k`, `?`, `g s`), which binding a key
 * press completes, and which bindings collide. Pure: no DOM, so that it can be tested.
 */

/** One key and its modifiers. `mod` is ⌘ on macOS and Ctrl elsewhere. */
export interface Chord {
  readonly key: string
  readonly mod: boolean
  readonly alt: boolean
  /** Only for named keys (`shift+enter`): a printed key such as `?` already says its Shift. */
  readonly shift: boolean
}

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
        shift: modifiers.includes("shift") && key.length > 1,
      }
    })

/** One chord as `KeyCombo` of the components reads it: `Mod+K`, `?`. */
export const comboOf = (chord: Chord): string =>
  [
    ...(chord.mod ? ["Mod"] : []),
    ...(chord.alt ? ["Alt"] : []),
    ...(chord.shift ? ["Shift"] : []),
    chord.key.length === 1
      ? chord.key.toUpperCase()
      : `${chord.key.charAt(0).toUpperCase()}${chord.key.slice(1)}`,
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
}

/** A key pressed, as the listener reads it. */
export interface KeyPress {
  /** The `key` of the event, e.g. `g`, `?` or `Enter`. */
  readonly key: string
  readonly mod: boolean
  readonly alt: boolean
  readonly shift: boolean
  /** In a text field, a `contenteditable` or a select. */
  readonly inField: boolean
  /** Inside a dialog over the page (the palette included). */
  readonly inDialog: boolean
  readonly at: number
}

/** The first key of a sequence typed, and when; `null` when none waits for its second key. */
export type Pending = { readonly chord: Chord; readonly at: number } | null

/**
 * The binding `press` completes, and the key that now waits for its second one:
 * - a chord with `mod` works in fields too (`mod+k` types nothing), never inside a dialog;
 * - a plain key never in a field, never inside a dialog, never with Alt;
 * - a key that does not complete the pending sequence drops it and counts as itself.
 */
export const pressKey = (
  bindings: ReadonlyArray<Binding>,
  pending: Pending,
  press: KeyPress,
): { readonly pending: Pending; readonly match: Binding | null } => {
  const key = keyOf(press.key)
  const chord: Chord = { key, mod: press.mod, alt: press.alt, shift: press.shift && key.length > 1 }
  if (press.inDialog) return { pending: null, match: null }
  if (chord.mod || chord.alt) {
    const match =
      bindings.find(
        ({ keys }) => keys.length === 1 && keys[0] !== undefined && sameChord(keys[0], chord),
      ) ?? null
    return { pending: null, match }
  }
  if (press.inField) return { pending: null, match: null }
  if (pending !== null && press.at - pending.at <= SEQUENCE_MS) {
    const completed = bindings.find(
      ({ keys }) =>
        keys.length === 2 &&
        keys[0] !== undefined &&
        keys[1] !== undefined &&
        sameChord(keys[0], pending.chord) &&
        sameChord(keys[1], chord),
    )
    if (completed !== undefined) return { pending: null, match: completed }
  }
  const single = bindings.find(
    ({ keys }) => keys.length === 1 && keys[0] !== undefined && sameChord(keys[0], chord),
  )
  if (single !== undefined) return { pending: null, match: single }
  const starts = bindings.some(
    ({ keys }) => keys.length === 2 && keys[0] !== undefined && sameChord(keys[0], chord),
  )
  return { pending: starts ? { chord, at: press.at } : null, match: null }
}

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
