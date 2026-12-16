import { useAtomSet } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { useEffect } from "react"

/**
 * The places the person looks at beside the current route, once per component that shows them
 * (`useShowing`): what the notifications about them say is read at once, not toasted.
 */
export const showingAtom = Atom.make<ReadonlyArray<string>>([]).pipe(Atom.keepAlive)

/**
 * While the calling component is mounted, each of `paths` (`/sessions/<id>`) is looked at as the
 * route is: a notification about it, or under it, is read at once and does not toast, while the
 * tab is visible.
 */
export const useShowing = (paths: ReadonlyArray<string>): void => {
  const setShowing = useAtomSet(showingAtom)
  const key = paths.join("\n")
  useEffect(() => {
    const mine = key === "" ? [] : key.split("\n")
    if (mine.length === 0) return
    setShowing((showing) => [...showing, ...mine])
    return () =>
      setShowing((showing) => {
        const left = [...showing]
        for (const path of mine) {
          const at = left.indexOf(path)
          if (at !== -1) left.splice(at, 1)
        }
        return left
      })
  }, [key, setShowing])
}
