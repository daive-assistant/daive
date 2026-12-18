// @vitest-environment happy-dom
import {
  AssistantText,
  ME_GRANT,
  Session,
  SessionEntry,
  type SessionEvent,
  type SessionSleep,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
  wakeMessageOf,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import { SLEEP_CALL } from "./model/conversationModel.ts"
import SessionPage from "./pages/SessionPage.tsx"
import { cleanup, makeFakeDaive, mountOn } from "./redrawsHarness.tsx"

const EVENT = "gitlab.merge_request.pipelineFinished"
const FELL_ASLEEP = Date.UTC(2026, 11, 18, 13, 20)

const sleeping = (patch: Partial<SessionSleep> = {}): SessionSleep => ({
  id: "s-1f3a9c2e",
  until: { name: EVENT, entity: { kind: "gitlab.merge_request", id: "4211" }, where: "" },
  about: "team/api!42",
  deadline: Date.now() + 33 * 60_000,
  from: { at: 0, id: "" },
  state: "asleep",
  since: FELL_ASLEEP,
  held: null,
  lost: false,
  wake: null,
  ...patch,
})

const session = (sleep: SessionSleep | null) =>
  new Session({
    id: "s1",
    title: "Fix flaky checkout test",
    cwd: "/work/api",
    status: "idle",
    model: "opus",
    effort: "high",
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
    live: false,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
    sleep,
  })

const numbered = (events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: FELL_ASLEEP, event }))

const call = {
  minutes: 45,
  event: EVENT,
  about: "!42",
  note: "read the failed jobs, fix, push again",
}

const asleepConversation = numbered([
  new UserMessage({ text: "Fix the flaky checkout test" }),
  new AssistantText({ text: "Pushed the fix. I'll check the pipeline when it finishes." }),
  new ToolUse({ id: "u1", tool: SLEEP_CALL, input: call }),
  new ToolResult({
    id: "u1",
    isError: false,
    text: "You will fall asleep when this turn ends, until … End your turn now.",
  }),
  new TurnFinished({ error: null, costUsd: 0.1, durationMs: 1_000, asleep: true }),
])

const textOf = (container: HTMLElement) => container.textContent ?? ""

afterEach(cleanup)

describe("a session that sleeps", () => {
  it("draws its call as a card, the band above the composer, and offers to wake it", async () => {
    const fake = makeFakeDaive()
    fake.answer("WakeSession", () => undefined)
    fake.answer("CancelSleep", () => undefined)
    await fake.setSessions([session(sleeping())])
    await fake.addEntries("s1", asleepConversation)
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    const page = mounted.container

    // The card of the call: asleep since, until what, the note.
    const card = page.querySelector('section[aria-label="Claude\'s sleep"][data-seq]')
    assert.isNotNull(card)
    assert.include(textOf(card as HTMLElement), "Fell asleep at")
    assert.include(textOf(card as HTMLElement), `until ${EVENT} on !42, or`)
    assert.include(
      textOf(card as HTMLElement),
      "On waking: “read the failed jobs, fix, push again”",
    )

    // The band: its state, a countdown a screen reader does not read, its actions as buttons.
    const band = page.querySelector('[data-sleep="asleep"]')
    assert.isNotNull(band)
    const status = band?.querySelector('[role="status"]')
    assert.include(textOf(status as HTMLElement), `Asleep until ${EVENT} on team/api!42, or`)
    assert.include(textOf(status as HTMLElement), "in 33 min")
    assert.isNotNull(status?.querySelector('[aria-hidden="true"]'))
    const buttons = [...(band?.querySelectorAll("button") ?? [])]
    assert.deepStrictEqual(
      buttons.map((button) => button.textContent || button.getAttribute("aria-label")),
      ["Wake now", "Cancel the wake-up"],
    )
    // The composer says that writing wakes it.
    assert.strictEqual(
      page.querySelector("textarea")?.getAttribute("placeholder")?.split(" · ")[0],
      "Write to wake it now",
    )

    await act(async () => buttons[0]?.click())
    assert.deepStrictEqual(fake.calls("WakeSession"), [{ id: "s1" }])
    await act(async () => buttons[1]?.click())
    assert.deepStrictEqual(fake.calls("CancelSleep"), [{ id: "s1" }])
  })

  it("says each state of the band in its words", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session(sleeping({ state: "armed", since: null }))])
    await fake.addEntries("s1", asleepConversation.slice(0, 3))
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    const band = () => mounted.container.querySelector("[data-sleep]")
    assert.include(textOf(band() as HTMLElement), "Will sleep when this answer ends, until")
    assert.include(textOf(band() as HTMLElement), "Cancel")

    await fake.setSessions([session(sleeping({ state: "due", held: "place" }))])
    assert.include(
      textOf(band() as HTMLElement),
      "Time to wake up. Waiting for a free place: one is kept for you",
    )
    await fake.setSessions([session(sleeping({ state: "due", held: "paused" }))])
    assert.include(textOf(band() as HTMLElement), "Time to wake up. Automations are paused")
    await fake.setSessions([session(sleeping({ lost: true }))])
    assert.include(textOf(band() as HTMLElement), `Daive no longer knows ${EVENT} (is gitlab`)
    await fake.setSessions([
      session(sleeping({ state: "overslept", deadline: Date.now() - 25 * 3_600_000 })),
    ])
    assert.include(textOf(band() as HTMLElement), "It did not wake up alone")
    assert.include(textOf(band() as HTMLElement), "Discard")
    await fake.setSessions([session(null)])
    assert.isNull(band())
  })

  it("draws the message it woke up with as a card, and mine that cancelled it as mine", async () => {
    const fake = makeFakeDaive()
    const sleep = sleeping()
    const wake = wakeMessageOf(
      sleep,
      call.note,
      { _tag: "Event", id: "e1", name: EVENT, at: FELL_ASLEEP + 12 * 60_000, facts: {} },
      FELL_ASLEEP + 12 * 60_000,
    )
    await fake.setSessions([session(null)])
    await fake.addEntries("s1", [
      ...asleepConversation,
      ...numbered([
        new UserMessage({ text: wake }),
        new AssistantText({ text: "The pipeline failed on lint." }),
      ]).map((entry, index) => new SessionEntry({ ...entry, seq: 10 + index })),
    ])
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    const card = mounted.container.querySelector('section[aria-label="Claude woke up"]')
    assert.isNotNull(card)
    assert.include(textOf(card as HTMLElement), "Woke at")
    assert.include(textOf(card as HTMLElement), `${EVENT} on 4211`)
    assert.notInclude(textOf(card as HTMLElement), "<daive-wake")
    const show = card?.querySelector("button")
    await act(async () => show?.click())
    assert.include(textOf(card as HTMLElement), "<daive-wake")
  })
})
