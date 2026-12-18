import { RegistryContext, useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react"

/** How long the browser tab may stay behind before what it shows counts as unseen. */
const BEHIND_MS = 10_000

/** Whether the browser tab is in front: false ten seconds after it went behind, true at once back. */
const tab = (() => {
  let front = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const set = (next: boolean) => {
    if (next === front) return
    front = next
    for (const listener of listeners) listener()
  }
  const onVisibility = () => {
    clearTimeout(timer)
    if (document.visibilityState === "hidden") timer = setTimeout(() => set(false), BEHIND_MS)
    else set(true)
  }
  return {
    subscribe: (listener: () => void) => {
      if (listeners.size === 0) {
        front = document.visibilityState !== "hidden"
        document.addEventListener("visibilitychange", onVisibility)
      }
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size > 0) return
        clearTimeout(timer)
        document.removeEventListener("visibilitychange", onVisibility)
      }
    },
    snapshot: () => front,
    server: () => true,
  }
})()

/** `null` without a `Seen` above: the tab alone tells. */
const SeenContext = createContext<boolean | null>(null)

/**
 * What I can see: `when` here, every `Seen` above, and the browser tab in front (false ten seconds
 * after it went behind). What reads through `useSeenAtomValue` below it stops listening meanwhile.
 */
export const Seen = ({
  when,
  children,
}: {
  readonly when: boolean
  readonly children: ReactNode
}) => {
  const above = useContext(SeenContext)
  const front = useSyncExternalStore(tab.subscribe, tab.snapshot, tab.server)
  return <SeenContext value={when && above !== false && front}>{children}</SeenContext>
}

/** Whether what draws here is seen (`Seen`). */
export const useSeen = (): boolean => {
  const above = useContext(SeenContext)
  const front = useSyncExternalStore(tab.subscribe, tab.snapshot, tab.server)
  return above ?? front
}

/**
 * The atom's value while seen (`useSeen`, and `when` when given: a reader above its `Seen`); then
 * the last value read, without a subscription: an atom only read here stops, and is read once
 * again when it is seen. Unseen from the start, it is read once.
 */
export const useSeenAtomValue = <A,>(
  atom: Atom.Atom<A>,
  options?: { readonly when?: boolean | undefined },
): A => {
  const seen = useSeen() && (options?.when ?? true)
  const registry = useContext(RegistryContext)
  const last = useRef<{ readonly atom: Atom.Atom<A>; readonly value: A } | null>(null)
  const still = useMemo(() => {
    if (seen) return null
    const kept = last.current
    const value = kept !== null && kept.atom === atom ? kept.value : registry.get(atom)
    return Atom.make(() => value)
  }, [seen, atom, registry])
  const value = useAtomValue(still ?? atom)
  last.current = { atom, value }
  return value
}
