import { useAtomSet } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { useEffect } from "react"

/**
 * The places the person looks at beside the current route, once per component that shows them
 * (`useShowing`): what the notifications about them say is read at once, not toasted.
 */
export const showingAtom = Atom.make<ReadonlyArray<string>>([]).pipe(Atom.keepAlive)

/**
 * The places shown without being read, once per component that shows them (`useShowing` with
 * `glance`): while the window has the focus, a notification about them makes no toast and stays
 * unread; without it, it toasts as anywhere else.
 */
export const glancingAtom = Atom.make<ReadonlyArray<string>>([]).pipe(Atom.keepAlive)

/**
 * While the calling component is mounted, each of `paths` (`/sessions/<id>`) is looked at as the
 * route is: a notification about it, or under it, is read at once and does not toast, while the
 * tab is visible.
 *
 * `glance`: shown without being read. While the tab is visible and the window has the focus
 * (`document.hasFocus()`), a notification about it makes no toast; nothing is ever marked read.
 * Without the focus, it is as a place that is not shown: a toast, and the browser's notice.
 */
export const useShowing = (
  paths: ReadonlyArray<string>,
  options?: { readonly glance?: boolean },
): void => {
  const setShowing = useAtomSet(showingAtom)
  const setGlancing = useAtomSet(glancingAtom)
  const set = options?.glance === true ? setGlancing : setShowing
  const key = paths.join("\n")
  useEffect(() => {
    const mine = key === "" ? [] : key.split("\n")
    if (mine.length === 0) return
    set((places) => [...places, ...mine])
    return () =>
      set((places) => {
        const left = [...places]
        for (const path of mine) {
          const at = left.indexOf(path)
          if (at !== -1) left.splice(at, 1)
        }
        return left
      })
  }, [key, set])
}
