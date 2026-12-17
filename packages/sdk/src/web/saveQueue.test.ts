import { assert, describe, it } from "@effect/vitest"
import { makeSaveQueue, type SaveStep } from "./saveQueue.ts"

/** A promise and how to settle it from outside. */
const deferred = <A>() => {
  let resolve: (value: A) => void = () => {}
  const promise = new Promise<A>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/**
 * An editor that writes with its base: each write sends the base it reads when it starts, and is
 * refused when that base is not the one written last; the base the editor holds moves only when
 * it renders again (`render`), as a React page's does.
 */
const editor = () => {
  let stored = 0
  let shown = 0
  let renders: Array<() => void> = []
  const writes: Array<{ readonly base: number; readonly done: (ok: boolean) => void }> = []
  const steps: Array<SaveStep> = []
  const queue = makeSaveQueue({
    write: () => {
      const base = shown
      const { promise, resolve } = deferred<boolean>()
      writes.push({
        base,
        done: (ok) => {
          const accepted = ok && base === stored
          if (accepted) stored += 1
          resolve(accepted)
        },
      })
      return promise
    },
    settle: () => new Promise<void>((resolve) => renders.push(resolve)),
    report: (step) => steps.push(step),
  })
  const render = () => {
    shown = stored
    const waiting = renders
    renders = []
    for (const resolve of waiting) resolve()
  }
  return { queue, writes, steps, render, stored: () => stored }
}

describe("the save queue of an editor", () => {
  it("writes at once when nothing runs", async () => {
    const one = editor()
    const flushed = one.queue.flush()
    await tick()
    assert.strictEqual(one.writes.length, 1)
    one.writes[0]?.done(true)
    assert.isTrue(await flushed)
    assert.deepStrictEqual(one.steps, ["saving", "saved"])
  })

  it("writes a change made during a write once the editor took that write's base", async () => {
    const one = editor()
    const first = one.queue.flush()
    await tick()
    const second = one.queue.flush()
    one.writes[0]?.done(true)
    assert.isTrue(await first)
    await tick()
    // Not before the editor rendered: it would send the base the first write replaced.
    assert.strictEqual(one.writes.length, 1)
    one.render()
    await tick()
    assert.strictEqual(one.writes.length, 2)
    assert.strictEqual(one.writes[1]?.base, 1)
    one.writes[1]?.done(true)
    assert.isTrue(await second)
    assert.strictEqual(one.stored(), 2)
  })

  it("shares one next write between every flush asked while one runs", async () => {
    const one = editor()
    void one.queue.flush()
    await tick()
    const second = one.queue.flush()
    const third = one.queue.flush()
    assert.strictEqual(second, third)
    one.writes[0]?.done(true)
    await tick()
    one.render()
    await tick()
    assert.strictEqual(one.writes.length, 2)
    one.writes[1]?.done(true)
    assert.isTrue(await third)
  })

  it("keeps one write at a time, the queued one included", async () => {
    const one = editor()
    void one.queue.flush()
    await tick()
    const second = one.queue.flush()
    one.writes[0]?.done(true)
    await tick()
    one.render()
    await tick()
    // The second runs: a third waits for it, not for the first that ended.
    const third = one.queue.flush()
    await tick()
    assert.strictEqual(one.writes.length, 2)
    one.writes[1]?.done(true)
    assert.isTrue(await second)
    one.render()
    await tick()
    assert.strictEqual(one.writes.length, 3)
    one.writes[2]?.done(true)
    assert.isTrue(await third)
  })

  it("says a write failed, and a thrown save is a failure", async () => {
    const failing = makeSaveQueue({
      write: () => Promise.reject(new Error("down")),
      settle: () => Promise.resolve(),
      report: () => {},
    })
    assert.isFalse(await failing.flush())
    const steps: Array<SaveStep> = []
    const refused = makeSaveQueue({
      write: () => Promise.resolve(false),
      settle: () => Promise.resolve(),
      report: (step) => steps.push(step),
    })
    assert.isFalse(await refused.flush())
    assert.deepStrictEqual(steps, ["saving", "failed"])
  })
})
