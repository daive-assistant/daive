import { describe, expect, it } from "@effect/vitest"
import type { PipelineJob } from "../../shared/model.ts"
import { failedJobsMarkdown, inlineCode } from "./markdown.ts"

const job = (patch: Partial<PipelineJob>): PipelineJob => ({
  id: 1,
  name: "unit",
  stage: "test",
  status: "failed",
  allowFailure: false,
  trigger: false,
  duration: null,
  queuedDuration: null,
  url: null,
  failureReason: null,
  ...patch,
})

describe("the failed jobs, as a model reads them", () => {
  it("names each failed job and its stage as code, with its link, and nothing else", () => {
    expect(
      failedJobsMarkdown([
        job({ name: "unit", url: "https://gitlab.example.com/team/api/-/jobs/7" }),
        job({ name: "lint", stage: "check", allowFailure: true }),
        job({ name: "build", status: "success" }),
      ]),
    ).toBe(
      "- `unit` (stage `test`) https://gitlab.example.com/team/api/-/jobs/7\n- `lint` (stage `check`) (allowed to fail)",
    )
    expect(failedJobsMarkdown([job({ status: "success" })])).toBe("No failed job.")
  })

  it("keeps a name with backticks or line breaks on one line of code", () => {
    expect(inlineCode("a`b")).toBe("``a`b``")
    expect(inlineCode("`x`")).toBe("`` `x` ``")
    expect(inlineCode("one\ntwo")).toBe("`one two`")
  })
})
