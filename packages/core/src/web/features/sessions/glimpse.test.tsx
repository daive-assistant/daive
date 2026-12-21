// @vitest-environment happy-dom
import { SessionGlimpse as Glimpse, type GlimpseRow, ME_GRANT, Session } from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { SessionGlimpse } from "./components/SessionGlimpse.tsx"
import {
  Counted,
  cleanup,
  type FakeDaive,
  makeFakeDaive,
  mountOn,
  type Renders,
} from "./redrawsHarness.tsx"

const session = (id: string, lastWords: string | null = null) =>
  new Session({
    id,
    title: `Session ${id}`,
    cwd: "/work/api",
    status: "running",
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run: null,
    workspace: null,
    worktree: null,
    result: null,
    readOutside: false,
    grant: ME_GRANT,
    createdAt: 0,
    updatedAt: 0,
    started: true,
    live: true,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords,
    lastTool: null,
    context: null,
    receipt: null,
  })

const said = (seq: number, text: string): GlimpseRow => ({
  seq,
  at: seq,
  line: { _tag: "Said", text },
})
const ran = (seq: number, command: string): GlimpseRow => ({
  seq,
  at: seq,
  line: { _tag: "Called", tool: "Bash", target: command },
})

const send = (fake: FakeDaive, id: string, lines: ReadonlyArray<GlimpseRow>) =>
  fake.emit("WatchGlimpses", new Glimpse({ id, lines }))

const items = (container: HTMLElement) =>
  [...container.querySelectorAll("li")].map((one) => one.textContent)

afterEach(cleanup)

describe("what a session did last, on a tile", () => {
  it("shows the last rows only, in the words of its page", async () => {
    const fake = makeFakeDaive()
    const mounted = await mountOn(fake, <SessionGlimpse session={session("s1")} rows={2} />)
    await send(fake, "s1", [said(1, "Looking"), ran(2, "pnpm test"), said(3, "Two failures")])
    assert.deepStrictEqual(items(mounted.container), ["Runspnpm test", "Two failures"])
    assert.strictEqual(fake.subscriptions("WatchGlimpses"), 1)
  })

  it("falls back to the last words of a session with no lines yet", async () => {
    const fake = makeFakeDaive()
    const mounted = await mountOn(
      fake,
      <SessionGlimpse session={session("s1", "All green")} rows={3} />,
    )
    assert.deepStrictEqual(items(mounted.container), ["All green"])
    await send(fake, "s1", [ran(1, "ls")])
    assert.deepStrictEqual(items(mounted.container), ["Runsls"])
    // The session was removed: its lines are empty, its last words are back.
    await send(fake, "s1", [])
    assert.deepStrictEqual(items(mounted.container), ["All green"])
  })

  it("shows nothing for a session nothing is known of", async () => {
    const fake = makeFakeDaive()
    const mounted = await mountOn(fake, <SessionGlimpse session={session("ghost")} rows={3} />)
    await send(fake, "s2", [said(1, "elsewhere")])
    assert.strictEqual(mounted.container.querySelector("ul"), null)
    assert.strictEqual(mounted.container.textContent, "")
  })

  it("draws again only the glimpse of the session that changed", async () => {
    const fake = makeFakeDaive()
    const renders: Renders = new Map()
    const mounted = await mountOn(
      fake,
      <>
        <Counted name="s1" renders={renders}>
          <SessionGlimpse session={session("s1")} rows={3} />
        </Counted>
        <Counted name="s2" renders={renders}>
          <SessionGlimpse session={session("s2")} rows={3} />
        </Counted>
      </>,
    )
    await send(fake, "s1", [said(1, "one")])
    await send(fake, "s2", [said(1, "two")])
    const before = new Map(renders)
    await send(fake, "s1", [said(1, "one"), said(2, "one more")])
    assert.strictEqual((renders.get("s1") ?? 0) - (before.get("s1") ?? 0), 1)
    assert.strictEqual(renders.get("s2"), before.get("s2"))
    assert.deepStrictEqual(items(mounted.container), ["one", "one more", "two"])
  })
})
