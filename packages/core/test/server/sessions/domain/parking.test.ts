import { Allow, Deny, PermissionRequest } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import {
  asked,
  canonical,
  decisionFor,
  keptOf,
  PARK_AFTER_MS,
  parkedAt,
  sameCall,
  scrubbedRequest,
  settling,
  shownOf,
  step,
  type Wait,
} from "../../../../src/server/sessions/domain/parking.ts"

const request = (id: string, input: unknown = { command: "npm test" }) =>
  new PermissionRequest({ id, tool: "Bash", input, title: null, reason: null, preview: null })

/** `wait` through `events`, as `step` takes them. */
const through = (wait: Wait, ...events: ReadonlyArray<Parameters<typeof step>[1]>) =>
  events.reduce<Wait | null>((now, event) => (now === null ? null : step(now, event)), wait)

describe("a request that waits for the person", () => {
  it("is asked, and parks once nobody answered in time", () => {
    const live = asked(request("r1"), 1_000)
    expect(live).toMatchObject({ _tag: "Asked", parksAt: 1_000 + PARK_AFTER_MS })
    expect(live.request.parksAt).toBe(1_000 + PARK_AFTER_MS)
    // Before its time, it stays asked.
    expect(step(live, { _tag: "Tick", now: 2_000 })).toBe(live)
    const parked = step(live, { _tag: "Tick", now: 1_000 + PARK_AFTER_MS })
    expect(parked).toMatchObject({ _tag: "Parked", since: 1_000 + PARK_AFTER_MS })
    expect(parked?.request.parkedAt).toBe(1_000 + PARK_AFTER_MS)
    expect(parked?.request.parksAt).toBeUndefined()
  })

  it("answered live, or cut with its turn, no longer waits", () => {
    const live = asked(request("r1"), 0)
    expect(step(live, { _tag: "Answer", decision: new Allow() })).toBeNull()
    expect(step(live, { _tag: "TurnEnded" })).toBeNull()
  })

  it("parks as Daive stops, and stays parked across turns", () => {
    const parked = step(asked(request("r1"), 0), { _tag: "Restart", now: 5 })
    expect(parked).toMatchObject({ _tag: "Parked", since: 5 })
    if (parked === null) return
    expect(step(parked, { _tag: "TurnEnded" })).toBe(parked)
    expect(step(parked, { _tag: "Tick", now: Number.MAX_SAFE_INTEGER })).toBe(parked)
    expect(shownOf(parked)?.id).toBe("r1")
  })

  it("answered once parked, holds the decision for Claude's same call", () => {
    const answered = through(parkedAt(request("r1"), 0), {
      _tag: "Answer",
      decision: new Deny({ reason: "no" }),
    })
    expect(answered?._tag).toBe("Answered")
    if (answered === null) return
    // No card any more: it waits for Claude, not for the person.
    expect(shownOf(answered)).toBeNull()
    // Claude asks again, under another id: the same tool with the same input gets the answer.
    const again = request("r2", { command: "npm test" })
    expect(decisionFor(answered, again)).toEqual(new Deny({ reason: "no" }))
    expect(step(answered, { _tag: "Asked", request: again, now: 1 })).toBeNull()
    // Another call does not.
    expect(decisionFor(answered, request("r3", { command: "rm -rf /" }))).toBeUndefined()
    expect(step(answered, { _tag: "Asked", request: request("r3", {}), now: 1 })).toBe(answered)
    // The turn started for it ends without Claude asking again: dropped.
    expect(step(answered, { _tag: "TurnEnded" })).toBeNull()
    // Cut by a restart before Claude asked again: the person is asked again.
    expect(step(answered, { _tag: "Restart", now: 9 })).toMatchObject({ _tag: "Parked", since: 9 })
  })

  it("parked, then asked again live, keeps its card", () => {
    const parked = parkedAt(request("r1"), 0)
    const live = step(parked, { _tag: "Asked", request: request("r2"), now: 10 })
    expect(live).toMatchObject({ _tag: "Asked", parksAt: 10 + PARK_AFTER_MS })
    expect(live?.request.id).toBe("r1")
  })

  it("is kept on disk as parked, whatever it was", () => {
    const answered = step(parkedAt(request("a"), 0), { _tag: "Answer", decision: new Allow() })
    if (answered === null) return expect.unreachable()
    const kept = keptOf([asked(request("live"), 0), parkedAt(request("old"), 3), answered], 7)
    expect(kept.map((one) => [one.id, one.parkedAt])).toEqual([
      ["live", 7],
      ["old", 3],
      ["a", 7],
    ])
  })
})

describe("sameCall", () => {
  it("reads the same input whatever the order of its keys", () => {
    expect(canonical({ b: 1, a: { d: [2, { y: 1, x: 0 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,{"x":0,"y":1}]},"b":1}',
    )
    const a = new PermissionRequest({ ...request("1"), input: { a: 1, b: 2 } })
    const b = new PermissionRequest({ ...request("2"), input: { b: 2, a: 1 } })
    expect(sameCall(a, b)).toBe(true)
    expect(sameCall(a, new PermissionRequest({ ...b, tool: "Write" }))).toBe(false)
  })
})

describe("a parked request as sessions.json keeps it", () => {
  it("holds no known secret, at any depth of its input, nor in its title", () => {
    const scrub = (text: string) => text.replaceAll("hunter22", "•••")
    const kept = scrubbedRequest(
      new PermissionRequest({
        id: "r1",
        tool: "Bash",
        input: { command: "curl -u me:hunter22 x", env: [{ value: "hunter22" }], n: 3 },
        title: "Run with hunter22",
        reason: null,
        preview: null,
      }),
      scrub,
    )
    expect(kept.input).toEqual({ command: "curl -u me:••• x", env: [{ value: "•••" }], n: 3 })
    expect(kept.title).toBe("Run with •••")
    expect(kept.id).toBe("r1")
    // Claude asks the call again after a restart, under another id: it matches what was kept
    // once scrubbed the same way.
    const again = request("r2", {
      command: "curl -u me:hunter22 x",
      env: [{ value: "hunter22" }],
      n: 3,
    })
    expect(sameCall(kept, again)).toBe(false)
    expect(sameCall(kept, scrubbedRequest(again, scrub))).toBe(true)
  })
})

describe("a launch card my answer acts on", () => {
  it("is neither parked by the clock nor dropped by the end of the turn, and a restart parks it", () => {
    const live = asked(request("card"), 0, 1_000)
    const taken = settling(live)
    if (taken === null) return expect.unreachable()
    expect(taken).toMatchObject({ _tag: "Settling", from: live })
    expect(through(taken, { _tag: "Tick", now: 5_000 })).toBe(taken)
    expect(through(taken, { _tag: "TurnEnded" })).toBe(taken)
    expect(through(taken, { _tag: "Asked", request: request("other"), now: 6 })).toBe(taken)
    expect(through(taken, { _tag: "Restart", now: 9 })).toMatchObject({
      _tag: "Parked",
      since: 9,
    })
    expect(keptOf([taken], 9).map((one) => one.id)).toEqual(["card"])
  })

  it("refuses a second answer, and shows it launching", () => {
    const parked = parkedAt(request("card"), 3)
    const taken = settling(parked)
    if (taken === null) return expect.unreachable()
    expect(taken).toMatchObject({ _tag: "Settling", from: parked })
    expect(settling(taken)).toBeNull()
    expect(settling({ _tag: "Answered", request: request("x"), decision: new Allow() })).toBeNull()
    expect(shownOf(taken)?.launching).toBe(true)
    expect(shownOf(parked)?.launching).toBeUndefined()
  })
})
