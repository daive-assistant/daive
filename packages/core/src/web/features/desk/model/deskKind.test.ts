import { AttentionItem, type PermissionRequest } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { deskKindOf } from "./deskKind.ts"

const item = (fields: Partial<ConstructorParameters<typeof AttentionItem>[0]>): AttentionItem =>
  new AttentionItem({
    id: "x",
    group: "answer",
    tier: "blocking",
    source: { _tag: "Session", id: "s1" },
    title: { literal: "t" },
    context: null,
    why: { literal: "w" },
    since: 1,
    expiresAt: null,
    snoozedUntil: null,
    href: "/",
    done: null,
    ...fields,
  })

const request = (tool: string) => ({ tool, preview: null }) as unknown as PermissionRequest

describe("deskKindOf", () => {
  it("reads a request's kind in its session", () => {
    const line = item({ source: { _tag: "Request", session: "s1", request: "r1" } })
    expect(deskKindOf(line, () => request("Bash"))).toBe("permission")
    expect(deskKindOf(line, () => request("AskUserQuestion"))).toBe("question")
    expect(deskKindOf(line, () => request("ExitPlanMode"))).toBe("plan")
    expect(deskKindOf(line, () => undefined)).toBe("other")
  })

  it("tells a run's card of a write from its other waits, and a go-ahead", () => {
    expect(
      deskKindOf(item({ source: { _tag: "Run", id: "r", wait: "confirm:1" } }), () => undefined),
    ).toBe("confirm")
    expect(
      deskKindOf(item({ source: { _tag: "Run", id: "r", wait: "reply:1" } }), () => undefined),
    ).toBe("wait")
    expect(
      deskKindOf(
        item({ group: "approve", source: { _tag: "Run", id: "r", wait: null } }),
        () => undefined,
      ),
    ).toBe("approval")
    expect(deskKindOf(undefined, () => undefined)).toBe("other")
  })
})
