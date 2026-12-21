/**
 * Counts the renders of each tile, as React's developer tools see them: the hook React reads when
 * it loads, told of every commit. Imported first by a test, before anything that loads
 * `react-dom` (a bare import, which keeps its place): React reads the hook only then. For the
 * tests (happy-dom) alone.
 */

/** What React's renderer gives of one node of its tree, as far as the count reads it. */
interface Fiber {
  readonly tag: number
  readonly type: { readonly displayName?: string; readonly name?: string } | string | null
  readonly flags: number
  readonly memoizedProps: { readonly id?: unknown } | null
  readonly alternate: Fiber | null
  readonly child: Fiber | null
  readonly sibling: Fiber | null
}

/** A function, a class, a `forwardRef` and a simple `memo`: what renders. */
const COMPONENTS = new Set([0, 1, 11, 15])

/** React's `PerformedWork`: the component ran in this commit. */
const PERFORMED_WORK = 1

/** How many times each tile rendered since the last `resetRenders`, by its id. */
const renders = new Map<string, number>()

/** The component whose renders are counted, by its name. */
const TILE = "TileFrame"

export const resetRenders = () => renders.clear()

/** The tiles that rendered since the last `resetRenders`, with how many times. */
export const tileRenders = (): ReadonlyMap<string, number> => new Map(renders)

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
      (fiber.alternate === null || (fiber.flags & PERFORMED_WORK) !== 0) &&
      nameOf(fiber) === TILE
    ) {
      const id = String(fiber.memoizedProps?.id ?? "")
      renders.set(id, (renders.get(id) ?? 0) + 1)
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
