import { describe, expect, it } from "@effect/vitest"
import { referencesIn } from "./references.ts"

const URL_41 = "https://gitlab.example.com/team/api/-/merge_requests/41"

describe("referencesIn", () => {
  it("finds a merge request of the same project, an issue and a person", () => {
    const found = referencesIn("Follows !38, fixes #12, thanks @ana.", "team/api", URL_41)
    expect(found.map((one) => one.text)).toEqual(["!38", "#12", "@ana"])
    expect(found.map((one) => one.reference)).toEqual([
      { _tag: "MergeRequest", project: "team/api", iid: 38 },
      {
        _tag: "Issue",
        project: "team/api",
        iid: 12,
        url: "https://gitlab.example.com/team/api/-/issues/12",
      },
      { _tag: "Person", username: "ana", url: "https://gitlab.example.com/ana" },
    ])
  })

  it("reads another project's reference whole", () => {
    const [one] = referencesIn("See team/web!12.", "team/api", URL_41)
    expect(one?.text).toBe("team/web!12")
    expect(one?.reference).toEqual({ _tag: "MergeRequest", project: "team/web", iid: 12 })
  })

  it("links a reference of a nested group to the instance's root", () => {
    const [one] = referencesIn(
      "Blocked by #7",
      "org/team/api",
      "https://gitlab.example.com/org/team/api/-/merge_requests/3",
    )
    expect(one?.reference).toEqual({
      _tag: "Issue",
      project: "org/team/api",
      iid: 7,
      url: "https://gitlab.example.com/org/team/api/-/issues/7",
    })
  })

  it("leaves an address, a word and an anchor alone", () => {
    expect(referencesIn("mail ana@example.com, x#1, C#, page#top", "team/api", URL_41)).toEqual([])
  })

  it("gives where each one is, for the text around it", () => {
    const text = "(!38)"
    const [one] = referencesIn(text, "team/api", URL_41)
    expect(text.slice(one?.start, one?.end)).toBe("!38")
  })
})
