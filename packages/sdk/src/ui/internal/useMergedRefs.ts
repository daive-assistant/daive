import { type Ref, type RefCallback, useCallback } from "react"

/** One ref callback that feeds a component's own ref and the one its parent gave. */
export const useMergedRefs = <A>(...refs: ReadonlyArray<Ref<A> | undefined>): RefCallback<A> =>
  useCallback((node: A | null) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node)
      else if (ref !== null && ref !== undefined) ref.current = node
    }
  }, refs)
