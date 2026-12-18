import { describe, expect, it } from "@effect/vitest"
import { lettersMessageOf, lettersOf } from "./letters.ts"
import { runReportMessageOf } from "./RunReport.ts"

const runs = runReportMessageOf([
  {
    id: "run-1",
    action: "script:summarize",
    label: "Summarize",
    status: "succeeded",
    data: { verdict: "ok" },
    outside: false,
  },
])
const events =
  '<daive-events version="1">\n<event name="gitlab.merge_request.merged"/>\n</daive-events>\nAn event you listen to happened.'

describe("lettersOf", () => {
  it("gives two letters, runs then events, then what I wrote", () => {
    const read = lettersOf(lettersMessageOf([runs, events], "Merge it now"))
    expect(read?.letters.map((letter) => letter.from)).toEqual(["runs", "events"])
    expect(read?.letters[0]?.text).toBe(runs)
    expect(read?.letters[1]?.text).toBe(events)
    expect(read?.rest).toBe("Merge it now")
  })

  it("gives the letters alone, nothing after them", () => {
    expect(lettersOf(lettersMessageOf([runs]))).toEqual({
      letters: [{ from: "runs", text: runs }],
      rest: "",
    })
  })

  it("reads an ordinary message as no letter", () => {
    expect(lettersOf("Fix the redirect")).toBeNull()
    expect(lettersOf('I wrote <daive-runs version="1"> myself')).toBeNull()
    expect(lettersOf("<daive-runsy>x</daive-runsy>\nhello")).toBeNull()
  })

  it("keeps an envelope that is not closed as my text", () => {
    expect(lettersOf('<daive-runs version="1">\n<run id="x">')).toBeNull()
  })
})
