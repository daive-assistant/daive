/**
 * Counts the renders of each component by its name, as React's developer tools see them: the hook
 * React reads when it loads, told of every commit. Imported first by a test, before anything that
 * loads `react-dom` (a bare import, which keeps its place): React reads the hook only then. For
 * the tests (happy-dom) alone.
 */

/** What React's renderer gives of one node of its tree, as far as the count reads it. */
interface Fiber {
  readonly tag: number
  readonly type: { readonly displayName?: string; readonly name?: string } | string | null
  readonly flags: number
  readonly alternate: Fiber | null
  readonly child: Fiber | null
  readonly sibling: Fiber | null
}

/** A function, a class, a `forwardRef` and a simple `memo`: what renders. */
const COMPONENTS = new Set([0, 1, 11, 15])

/** React's `PerformedWork`: the component ran in this commit. */
const PERFORMED_WORK = 1

/** How many times each component rendered since the last `resetRenders`, by its name. */
export const renders = new Map<string, number>()

export const resetRenders = () => renders.clear()

/** How many times `name` rendered since the last `resetRenders`. */
export const rendersOf = (name: string) => renders.get(name) ?? 0

const nameOf = (fiber: Fiber) =>
  typeof fiber.type === "object" && fiber.type !== null
    ? (fiber.type.displayName ?? fiber.type.name ?? "")
    : typeof fiber.type === "function"
      ? ((fiber.type as { readonly name?: string }).name ?? "")
      : ""

/** Counts what rendered from `first` and its siblings down, skipping what this commit left alone. */
const visit = (first: Fiber | null) => {
  for (let fiber = first; fiber !== null; fiber = fiber.sibling) {
    if (
      COMPONENTS.has(fiber.tag) &&
      (fiber.alternate === null || (fiber.flags & PERFORMED_WORK) !== 0)
    ) {
      const name = nameOf(fiber)
      if (name !== "") renders.set(name, (renders.get(name) ?? 0) + 1)
    }
    // A subtree the commit did not reach shares its child with the tree before.
    if (fiber.child !== null && fiber.child !== fiber.alternate?.child) visit(fiber.child)
  }
}

declare global {
  var __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown
}

globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
  isDisabled: false,
  supportsFiber: true,
  renderers: new Map(),
  inject: () => 1,
  onCommitFiberRoot: (_renderer: number, root: { readonly current: Fiber }) => visit(root.current),
  onCommitFiberUnmount: () => undefined,
  onPostCommitFiberRoot: () => undefined,
  checkDCE: () => undefined,
}
