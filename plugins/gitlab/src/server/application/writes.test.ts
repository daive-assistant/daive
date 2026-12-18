import type { Text } from "@daive/sdk/contracts"
import { RemoteError } from "@daive/sdk/server"
import { describe, expect, it } from "@effect/vitest"
import { GitLabMessages } from "../../messages.ts"
import { writeFailedOf } from "./writes.ts"

const keyOf = (text: Text) => ("key" in text ? text.key : null)

const refusal = { message: GitLabMessages.text("labels.refused"), reason: "Refused." }

/** What a write that met `error` says: its sentence's key, and its reason. */
const said = (reason: RemoteError["reason"], status: number | null) => {
  const failed = writeFailedOf(
    new RemoteError({ reason, status, code: null }),
    "the labels may have been added",
    refusal,
  )
  return { key: keyOf(failed.message), reason: failed.reason }
}

describe("writeFailedOf: what a write that GitLab did not take says", () => {
  it("says it may have been taken when GitLab did not answer, failed on its side, or answered oddly", () => {
    for (const [reason, status] of [
      ["unreachable", null],
      ["failed", 500],
      ["unexpected", 200],
      ["unexpected", 201],
    ] as const) {
      const { key, reason: why } = said(reason, status)
      expect(key, `${reason} ${status}`).toMatch(/^gitlab\.write\.(unanswered|uncertain)$/)
      expect(why).toContain("the labels may have been added")
    }
  })

  it("says nothing was sent when GitLab limits the requests", () => {
    const { key, reason } = said("limited", 429)
    expect(key).toBe("gitlab.write.limited")
    expect(reason).toContain("Nothing was sent")
    expect(reason).not.toContain("the labels may have been added")
  })

  it("says nothing was changed when GitLab refused it", () => {
    expect(said("failed", 422).key).toBe("gitlab.labels.refused")
    expect(said("failed", 400).key).toBe("gitlab.labels.refused")
    expect(said("failed", 405).key).toBe("gitlab.write.failed")
    expect(said("forbidden", 403).key).toBe("gitlab.write.forbidden")
  })
})
