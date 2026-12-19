import type { SendWhen } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import {
  listeningMessages,
  releaseOf,
  sendWhenDeadlineOk,
  sendWhenOf,
} from "../../../../src/server/sessions/domain/sendWhen.ts"

const HOUR = 3_600_000
const NOW = 1_765_958_400_000

const onEvent = (over: Partial<SendWhen> = {}): SendWhen => ({
  ...sendWhenOf(
    {
      until: {
        name: "gitlab.merge_request.merged",
        entity: { kind: "gitlab.merge_request", id: "42" },
        where: "",
      },
      about: "team/api!42",
      deadline: NOW + HOUR,
      atDeadline: "ask",
    },
    NOW,
  ),
  ...over,
})

describe("send when", () => {
  it("keeps a deadline ahead, at most seven days away", () => {
    expect(sendWhenDeadlineOk(NOW + 60_000, NOW)).toBe(true)
    expect(sendWhenDeadlineOk(NOW + 7 * 24 * HOUR, NOW)).toBe(true)
    expect(sendWhenDeadlineOk(NOW, NOW)).toBe(false)
    expect(sendWhenDeadlineOk(NOW + 7 * 24 * HOUR + 1, NOW)).toBe(false)
    expect(sendWhenDeadlineOk(Number.NaN, NOW)).toBe(false)
  })

  it("listens from when it was queued, and forgets `about` without an event", () => {
    const when = onEvent()
    expect(when.from).toEqual({ at: NOW, id: "" })
    expect(when.expired).toBe(false)
    const atTime = sendWhenOf(
      { until: null, about: "team/api!42", deadline: NOW + HOUR, atDeadline: "send" },
      NOW,
    )
    expect(atTime.about).toBeNull()
  })

  it("leaves on its event, and at its deadline only as I said", () => {
    const event = { _tag: "Event", id: "e", name: "x", at: NOW, facts: {} } as const
    const deadline = { _tag: "Deadline", lateMs: 0, why: "onTime" } as const
    expect(releaseOf(onEvent(), event)).toBe("send")
    expect(releaseOf(onEvent(), deadline)).toBe("expire")
    expect(releaseOf(onEvent({ atDeadline: "send" }), deadline)).toBe("send")
    expect(releaseOf(onEvent({ until: null, atDeadline: "ask" }), deadline)).toBe("send")
  })

  it("waits for me a day late, and once expired nothing moves it", () => {
    const late = { _tag: "Deadline", lateMs: 24 * HOUR + 1, why: "off" } as const
    expect(releaseOf(onEvent({ atDeadline: "send" }), late)).toBe("expire")
    const event = { _tag: "Event", id: "e", name: "x", at: NOW, facts: {} } as const
    expect(releaseOf(onEvent({ expired: true }), event)).toBeNull()
  })

  it("listens only with the messages that wait and did not expire", () => {
    const queue = [
      { id: "a", text: "plain", at: NOW },
      { id: "b", text: "waits", at: NOW, when: onEvent() },
      { id: "c", text: "expired", at: NOW, when: onEvent({ expired: true }) },
    ]
    expect(listeningMessages(queue).map((one) => one.id)).toEqual(["b"])
  })
})
