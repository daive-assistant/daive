import { assert, describe, it } from "@effect/vitest"
import { RunRpcs } from "../runs/RunRpcs.ts"
import { CatalogRpcs } from "./CatalogRpcs.ts"

describe("the RPCs of the catalog and of the runs", () => {
  it("are the catalog's reads, nothing that writes", () => {
    assert.deepStrictEqual(
      [...CatalogRpcs.requests.keys()],
      [
        "WatchCatalog",
        "ListTargets",
        "WatchTargets",
        "ListParsedTargets",
        "ListLaunchReads",
        "WatchRelatedTargets",
        "ListLinks",
      ],
    )
  })

  it("are one launch, and what I do to a run", () => {
    assert.deepStrictEqual(
      [...RunRpcs.requests.keys()],
      [
        "Launch",
        "WatchRuns",
        "WatchRun",
        "WatchRunLog",
        "StopRun",
        "PauseRun",
        "AbandonRun",
        "ResumeRun",
        "AnswerWait",
        "DismissRun",
        "ListRanHere",
        "WatchSessionTargets",
      ],
    )
  })

  it("share no name: the core serves them as one group", () => {
    const shared = [...CatalogRpcs.requests.keys()].filter((tag) => RunRpcs.requests.has(tag))
    assert.deepStrictEqual(shared, [])
  })
})
