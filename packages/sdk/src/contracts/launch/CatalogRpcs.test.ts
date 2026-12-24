import { assert, describe, it } from "@effect/vitest"
import { RunRpcs } from "../runs/RunRpcs.ts"
import { CatalogRpcs, launchableIn } from "./CatalogRpcs.ts"

describe("an action found by its subject", () => {
  it("is the listed one, else the unlisted one, else none", () => {
    const on = (name: string, said: string) => ({ subject: { kind: "agent", name }, said })
    const catalog = {
      launchables: [on("fix", "listed")],
      unlisted: [on("fix", "unlisted"), on("draft", "unlisted")],
    }
    const said = (name: string) => launchableIn(catalog, { kind: "agent", name })?.said
    assert.deepStrictEqual(
      [said("fix"), said("draft"), said("gone")],
      ["listed", "unlisted", undefined],
    )
  })
})

describe("the RPCs of the catalog and of the runs", () => {
  it("are the catalog's reads, nothing that writes", () => {
    assert.deepStrictEqual(
      [...CatalogRpcs.requests.keys()],
      [
        "WatchCatalog",
        "ListTargets",
        "WatchTargets",
        "ListParsedTargets",
        "ListRelationItems",
        "WatchRelationItems",
        "ListLaunchReads",
        "WatchRelatedTargets",
        "ListLinks",
      ],
    )
  })

  it("are one launch, my answer to Claude's, and what I do to a run", () => {
    assert.deepStrictEqual(
      [...RunRpcs.requests.keys()],
      [
        "Launch",
        "AnswerLaunch",
        "WatchRuns",
        "WatchRun",
        "WatchRunLog",
        "WatchRunSteps",
        "ReadRunStep",
        "WatchWouldDos",
        "WatchRunChecks",
        "ReadCheckFreshness",
        "TryCommand",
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
