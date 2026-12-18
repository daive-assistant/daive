import { RegistryContext, useAtom, useAtomValue } from "@effect/atom-react"
import { Option } from "effect"
import { Atom } from "effect/reactivity"
import { createContext, useCallback, useContext } from "react"
import type { Density } from "../../model/densityModel.ts"

/**
 * What I opened and closed in a conversation, by key, kept alive per session: a thinking block, a
 * call, a group, an old turn stay as I left them across reconnects, pages and the Changes tab.
 * The truth: each line reads its own atom over it (`foldAtom`).
 */
export const foldsAtom = Atom.family((_session: string) =>
  Atom.make<ReadonlyMap<string, boolean>>(new Map()).pipe(Atom.keepAlive),
)

/** The key of `foldAtom`: a session and a line of its conversation. */
const lineKey = (session: string, key: string) => `${session}\u0000${key}`

/**
 * What I chose for one line (`<session>\0<key>`), `undefined` until I chose: it changes only when
 * that line does, so that opening one line draws that line alone.
 */
const foldAtom = Atom.family((line: string) => {
  const cut = line.indexOf("\u0000")
  const folds = foldsAtom(line.slice(0, cut))
  const key = line.slice(cut + 1)
  return Atom.writable(
    (get): boolean | undefined => get(folds).get(key),
    (ctx, open: boolean) => ctx.set(folds, new Map(ctx.get(folds)).set(key, open)),
  )
})

/**
 * The old turns I opened in the session, by their key: the same `Set` while its members stay.
 */
export const openedTurnsAtom = Atom.family((session: string) =>
  Atom.make((get): ReadonlySet<string> => {
    const opened = new Set(
      [...get(foldsAtom(session)).entries()].flatMap(([key, open]) =>
        open && key.startsWith("turn-") ? [key] : [],
      ),
    )
    const before = get.self<ReadonlySet<string>>()
    return Option.isSome(before) &&
      before.value.size === opened.size &&
      [...opened].every((key) => before.value.has(key))
      ? before.value
      : opened
  }),
)

/** The session whose conversation is drawn: the key of its folds. */
export const ConversationSession = createContext("")

/** No line: nothing to fold. */
const NO_LINE = Atom.writable(
  (): boolean | undefined => undefined,
  () => undefined,
)

/**
 * Whether the line `key` is open (`byDefault` until I chose), how to toggle it, and how to set it;
 * `null`: no line, closed.
 */
export const useFold = (key: string | null, byDefault: boolean) => {
  const session = useContext(ConversationSession)
  const [chosen, set] = useAtom(key === null ? NO_LINE : foldAtom(lineKey(session, key)))
  const open = chosen ?? byDefault
  const toggle = useCallback(() => set(!open), [set, open])
  return [open, toggle, set] as const
}

/** Whether the line `key` of the session `session` is open, from outside its conversation. */
export const useLineOpen = (session: string, key: string | null): boolean =>
  useAtomValue(key === null ? NO_LINE : foldAtom(lineKey(session, key))) === true

/** Opens the line `key` of the session `session`, from outside a conversation. */
export const useOpenLine = () => {
  const registry = useContext(RegistryContext)
  return useCallback(
    (session: string, key: string) => registry.set(foldAtom(lineKey(session, key)), true),
    [registry],
  )
}

/** Opens the line `key` of the session `session` if it is closed, closes it if it is open. */
export const useToggleLine = () => {
  const registry = useContext(RegistryContext)
  return useCallback(
    (session: string, key: string) => {
      const line = foldAtom(lineKey(session, key))
      registry.set(line, !(registry.get(line) ?? false))
    },
    [registry],
  )
}

/** The `seq` of the search hit shown, for its block to stand out. */
export const ShownHit = createContext<number | null>(null)

/**
 * The density a turn is drawn in (`summary` turned to `normal` by its « steps »): what its calls
 * and its thinking open by default, before I fold them.
 */
export const TurnDensity = createContext<Density>("normal")
