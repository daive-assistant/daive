import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  queuedOf,
  SessionQueuesFile,
  savedQueuesOf,
} from "../../../../src/server/sessions/domain/sessionQueuesFile.ts"

const SECRET = "s3cr3t-token"
const scrub = (text: string) => text.replaceAll(SECRET, "•••")

describe("session-queues.json", () => {
  it("keeps what the sessions of no run queued, by session, who sent it always written", () => {
    const saved = savedQueuesOf(
      [
        {
          session: "s1",
          run: null,
          kept: false,
          messages: [
            { id: "m1", text: "run the tests again", at: 1 },
            { id: "m2", text: "then open the MR", at: 2, by: "plugin" },
          ],
        },
        // A run's session keeps nothing: its kind decides.
        { session: "s2", run: "r1", kept: false, messages: [{ id: "m3", text: "go", at: 3 }] },
        // Nothing queued: nothing written.
        { session: "s3", run: null, kept: true, messages: [] },
      ],
      scrub,
    )
    expect(saved).toEqual({
      version: 1,
      queues: {
        s1: {
          kept: false,
          messages: [
            { id: "m1", text: "run the tests again", by: "me", at: 1 },
            { id: "m2", text: "then open the MR", by: "plugin", at: 2 },
          ],
        },
      },
    })
    expect(Schema.decodeUnknownSync(SessionQueuesFile)(saved)).toEqual(saved)
  })

  it("never writes a message that holds a known secret", () => {
    const saved = savedQueuesOf(
      [
        {
          session: "s1",
          run: null,
          kept: true,
          messages: [
            { id: "m1", text: `use ${SECRET}`, at: 1 },
            { id: "m2", text: "and say so", at: 2 },
          ],
        },
        { session: "s2", run: null, kept: false, messages: [{ id: "m3", text: SECRET, at: 3 }] },
      ],
      scrub,
    )
    expect(saved.queues).toEqual({
      s1: { kept: true, messages: [{ id: "m2", text: "and say so", by: "me", at: 2 }] },
    })
    expect(JSON.stringify(saved)).not.toContain(SECRET)
  })

  it("gives the messages back as the session held them", () => {
    expect(
      queuedOf({
        kept: true,
        messages: [
          { id: "m1", text: "a", by: "me", at: 1 },
          { id: "m2", text: "b", by: "plugin", at: 2 },
        ],
      }),
    ).toEqual([
      { id: "m1", text: "a", at: 1 },
      { id: "m2", text: "b", at: 2, by: "plugin" },
    ])
  })
})
