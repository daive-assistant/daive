import { useAtom } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { createContext, useContext } from "react"

/**
 * What I opened and closed in a conversation, by key, kept alive per session: a thinking block, a call, a group, an old turn stay as I left them across
 * reconnects, pages and the Changes tab.
 */
const foldsAtom = Atom.family((_session: string) =>
  Atom.make<ReadonlyMap<string, boolean>>(new Map()).pipe(Atom.keepAlive),
)

/** The session whose conversation is drawn: the key of its folds. */
export const ConversationSession = createContext("")

/** Whether `key` is open (`byDefault` until I chose), and how to toggle it. */
export const useFold = (key: string, byDefault: boolean) => {
  const [folds, setFolds] = useAtom(foldsAtom(useContext(ConversationSession)))
  const open = folds.get(key) ?? byDefault
  const set = (next: boolean) => setFolds(new Map(folds).set(key, next))
  return [open, () => set(!open), set] as const
}

/** The old turns I opened, by their key. */
export const useOpenedTurns = (session: string) => {
  const [folds, setFolds] = useAtom(foldsAtom(session))
  const opened = new Set(
    [...folds.entries()].flatMap(([key, open]) => (open && key.startsWith("turn-") ? [key] : [])),
  )
  const open = (key: string) => setFolds(new Map(folds).set(key, true))
  return [opened as ReadonlySet<string>, open] as const
}

/** The `seq` of the search hit shown, for its block to stand out and its group to open. */
export const ShownHit = createContext<number | null>(null)
