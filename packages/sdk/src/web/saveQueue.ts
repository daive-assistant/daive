/** Where a write of the queue stands, as `useAutosave` shows it. */
export type SaveStep = "saving" | "saved" | "failed"

export interface SaveQueue {
  /**
   * Writes now, or once the write under way is done and the editor took what it wrote: every
   * flush asked meanwhile shares that one next write. Resolves `true` once written.
   */
  readonly flush: () => Promise<boolean>
}

/**
 * One write at a time, for an editor that writes as I type (`useAutosave`). A write reads what to
 * write when it starts (`write`: the editor's latest save, with its latest base), never when it
 * was asked; one asked while another runs waits for it, then for `settle` (the editor rendered
 * again with the base that write moved), and all those asked meanwhile share it. Pure but for
 * what it is given.
 */
export const makeSaveQueue = ({
  write,
  settle,
  report,
}: {
  readonly write: () => Promise<boolean>
  readonly settle: () => Promise<void>
  readonly report: (step: SaveStep) => void
}): SaveQueue => {
  let running: Promise<boolean> | null = null
  let waiting: Promise<boolean> | null = null
  const start = (): Promise<boolean> => {
    report("saving")
    const once: Promise<boolean> = Promise.resolve()
      .then(write)
      .catch(() => false)
      .then((ok) => {
        // Only the write that runs clears it: one queued behind may run already.
        if (running === once) running = null
        report(ok ? "saved" : "failed")
        return ok
      })
    running = once
    return once
  }
  const flush = (): Promise<boolean> => {
    if (waiting !== null) return waiting
    if (running === null) return start()
    const queued = running
      .then(() => settle())
      .then(() => {
        waiting = null
        return start()
      })
    waiting = queued
    return queued
  }
  return { flush }
}
