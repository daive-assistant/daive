import type { EventKind, QueuedMessage, SessionTarget } from "@daive/sdk/contracts"
import { sessionActivityOf, sessionStatusLookOf, sessionWorkState } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { composerStateOf, listed, openSessions, rowDetailOf, tabCounts } from "./sessionsModel.ts"
import {
  queuedLookOf,
  sendWhenAgainOf,
  sendWhenChoicesOf,
  sendWhenRequestOf,
  sleepActionsOf,
  sleepStripOf,
  wakesAtOf,
  wakeWhyOf,
} from "./sleepModel.ts"
import { request, session, sleep } from "./testing.ts"

const EVENT = "acme.ticket.closed"

describe("sleepStripOf", () => {
  it("shows nothing while Claude does not sleep", () => {
    assert.isNull(sleepStripOf({}))
    assert.isNull(sleepStripOf({ sleep: null }))
  })

  it("is armed while the turn runs, and offers Cancel", () => {
    const strip = sleepStripOf({ sleep: sleep({ state: "armed", since: null }) })
    assert.deepStrictEqual(strip, {
      kind: "armed",
      event: EVENT,
      about: "team/api!42",
      deadline: 2_000_000,
    })
    assert.deepStrictEqual(strip === null ? [] : sleepActionsOf(strip), ["cancel"])
  })

  it("is asleep until an event or a deadline, and offers Wake now and ×", () => {
    const strip = sleepStripOf({ sleep: sleep() })
    assert.deepStrictEqual(strip, {
      kind: "asleep",
      event: EVENT,
      about: "team/api!42",
      deadline: 2_000_000,
    })
    assert.deepStrictEqual(strip === null ? [] : sleepActionsOf(strip), ["wake", "cancel"])
  })

  it("is asleep until a time alone", () => {
    assert.deepStrictEqual(sleepStripOf({ sleep: sleep({ until: null, about: null }) }), {
      kind: "asleep",
      event: null,
      about: null,
      deadline: 2_000_000,
    })
  })

  it("says when its event is no longer declared, naming its plugin", () => {
    assert.deepStrictEqual(sleepStripOf({ sleep: sleep({ lost: true }) }), {
      kind: "lost",
      event: EVENT,
      plugin: "acme",
      deadline: 2_000_000,
    })
  })

  it("says why a due one has not started: no free place, or the pause", () => {
    assert.deepStrictEqual(sleepStripOf({ sleep: sleep({ state: "due", held: "place" }) }), {
      kind: "place",
    })
    assert.deepStrictEqual(sleepStripOf({ sleep: sleep({ state: "due", held: "paused" }) }), {
      kind: "paused",
    })
    assert.deepStrictEqual(sleepStripOf({ sleep: sleep({ state: "due", held: null }) }), {
      kind: "waking",
    })
    const held = sleepStripOf({ sleep: sleep({ state: "due", held: "place" }) })
    assert.deepStrictEqual(held === null ? [] : sleepActionsOf(held), ["wake", "cancel"])
  })

  it("is overslept a day late, and offers Wake now and Discard", () => {
    const strip = sleepStripOf({ sleep: sleep({ state: "overslept" }) })
    assert.deepStrictEqual(strip, { kind: "overslept", deadline: 2_000_000 })
    assert.deepStrictEqual(strip === null ? [] : sleepActionsOf(strip), ["wake", "discard"])
  })
})

describe("a session asleep, everywhere", () => {
  const asleep = session("1", "fix flaky test", "idle", { sleep: sleep() })

  it("is asleep, waits on the world, and wakes at its deadline at the latest", () => {
    assert.strictEqual(sessionActivityOf(asleep), "asleep")
    assert.strictEqual(sessionStatusLookOf(asleep), "asleep")
    assert.strictEqual(sessionWorkState(sessionStatusLookOf(asleep)), "waiting")
    assert.strictEqual(wakesAtOf(asleep), 2_000_000)
    assert.deepStrictEqual(rowDetailOf(asleep), { kind: "asleep", until: 2_000_000 })
  })

  it("still works while armed, and a request for me passes first", () => {
    const armed = session("1", "a", "running", { sleep: sleep({ state: "armed", since: null }) })
    assert.strictEqual(sessionStatusLookOf(armed), "running")
    const asks = session("1", "a", "idle", { sleep: sleep(), pending: [request("p")] })
    assert.strictEqual(sessionStatusLookOf(asks), "waiting")
    assert.isNull(wakesAtOf(session("1", "a", "idle", { sleep: sleep({ state: "due" }) })))
  })

  it("stays in Working, after the sessions that work, and in the open ones", () => {
    const working = session("2", "b", "running", { updatedAt: 1 })
    const done = session("3", "c", "idle", { updatedAt: 2 })
    const all = [done, asleep, working]
    assert.deepStrictEqual(
      listed(all, { tab: "working", search: "", workspace: null }).map((one) => one.id),
      ["2", "1"],
    )
    assert.strictEqual(tabCounts(all, null).done, 1)
    assert.deepStrictEqual(
      openSessions(all).map((one) => one.id),
      ["2", "1"],
    )
  })

  it("asks me to write to wake it", () => {
    assert.strictEqual(
      composerStateOf({ session: asleep, connected: true }).placeholder,
      "placeholderAsleep",
    )
  })
})

describe("wakeWhyOf", () => {
  it("reads why it woke up from the message Claude received", () => {
    const text =
      '<daive-wake id="s-1">\nYou asked Daive to wake you up. Why now: gitlab.merge_request.pipelineFinished on 4211 (pipeline: failed), 12 minutes after you fell asleep.\nThings may have moved since.\n</daive-wake>'
    assert.strictEqual(
      wakeWhyOf(text),
      "gitlab.merge_request.pipelineFinished on 4211 (pipeline: failed), 12 minutes after you fell asleep",
    )
    assert.isNull(wakeWhyOf("hello"))
  })
})

const kindOf = (name: string, label: string, entity?: string): EventKind => ({
  name,
  owner: name.split(".")[0] ?? name,
  label: { literal: label },
  description: label,
  data: { _tag: "Record", fields: {}, required: [] } as unknown as EventKind["data"],
  ...(entity === undefined ? {} : { entity }),
  version: 1,
})

const targetOf = (kind: string, id: string, label: string): SessionTarget => ({
  target: {
    ref: { kind, id },
    label,
    title: label,
    url: null,
    href: null,
    stages: [],
  },
  certainty: "certain" as SessionTarget["certainty"],
})

const KINDS = [
  kindOf("gitlab.merge_request.merged", "Merged", "gitlab.merge_request"),
  kindOf("gitlab.merge_request.pipelineFinished", "Pipeline finished", "gitlab.merge_request"),
  kindOf("tally.tick.added", "Tick added"),
]
const labelOf = (kind: EventKind) => ("literal" in kind.label ? kind.label.literal : kind.name)
const MR = targetOf("gitlab.merge_request", "42", "team/api!42")

describe("sendWhenChoicesOf", () => {
  it("offers the events of the kind of each target, found by what I type", () => {
    const groups = sendWhenChoicesOf([MR, MR], KINDS, "", labelOf)
    assert.strictEqual(groups.length, 1)
    assert.deepStrictEqual(
      groups[0]?.choices.map((one) => one.event.name),
      ["gitlab.merge_request.merged", "gitlab.merge_request.pipelineFinished"],
    )
    const typed = sendWhenChoicesOf([MR], KINDS, "pipe", labelOf)
    assert.deepStrictEqual(
      typed[0]?.choices.map((one) => one.key),
      ["gitlab.merge_request:42|gitlab.merge_request.pipelineFinished"],
    )
    assert.deepStrictEqual(sendWhenChoicesOf([MR], KINDS, "nothing like it", labelOf), [])
  })

  it("offers nothing without a target", () => {
    assert.deepStrictEqual(sendWhenChoicesOf([], KINDS, "", labelOf), [])
  })
})

describe("sendWhenRequestOf and sendWhenAgainOf", () => {
  it("waits for the event on the target, by the latest chosen, and opens on it again", () => {
    const [choice] = sendWhenChoicesOf([MR], KINDS, "merged", labelOf)[0]?.choices ?? []
    if (choice === undefined) return assert.fail("no choice")
    const request = sendWhenRequestOf(choice, "4h", "send", 1_000)
    assert.deepStrictEqual(request, {
      until: {
        name: "gitlab.merge_request.merged",
        entity: { kind: "gitlab.merge_request", id: "42" },
        where: "",
      },
      about: "team/api!42",
      deadline: 1_000 + 4 * 3_600_000,
      atDeadline: "send",
    })
    const queued: QueuedMessage = {
      id: "m",
      text: "go",
      at: 1_000,
      when: { ...request, from: { at: 1_000, id: "" }, expired: false },
    }
    assert.deepStrictEqual(sendWhenAgainOf(queued), {
      choice: choice.key,
      latest: "4h",
      atDeadline: "send",
    })
    assert.deepStrictEqual(queuedLookOf(queued), {
      kind: "when",
      event: "gitlab.merge_request.merged",
      about: "team/api!42",
      deadline: request.deadline,
    })
    assert.strictEqual(
      queuedLookOf({
        ...queued,
        when: { ...(queued.when as NonNullable<QueuedMessage["when"]>), expired: true },
      }).kind,
      "expired",
    )
    assert.deepStrictEqual(queuedLookOf({ id: "n", text: "now", at: 0 }), { kind: "turn" })
  })
})
