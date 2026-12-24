import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import { type CatalogSnapshot, subjectKey, type Text } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect } from "effect"

vi.setConfig({ testTimeout: 90_000 })

/** The team's project, whose seed `schedules` brings what a schedule may name. */
const PROJECT = fileURLToPath(new URL("../../../examples/team", import.meta.url))

/** The key of a text that has one. */
const keyOf = (text: Text | undefined): string | null =>
  text !== undefined && "key" in text ? text.key : null

describe("the seed `schedules` of the team's project", () => {
  it.live(
    "has its files in the home before Scripts reads its folders: the digest waits for my approval",
    () =>
      Effect.gen(function* () {
        const core = yield* coreClient
        // Scripts reads its folders and its approvals, then the catalog says which wait: when what
        // `ready` approves does not, and the digest still does.
        const catalog = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) => {
          const find = (key: string) =>
            it.launchables.find((one) => subjectKey(one.subject) === key)
          return (
            find("script:weekly-digest") !== undefined &&
            find("agent:tidy-the-changelog") !== undefined &&
            find("script:summarize") !== undefined &&
            find("script:summarize")?.waitsAlone === undefined
          )
        })
        const of = (key: string) =>
          catalog.launchables.find((one) => subjectKey(one.subject) === key)

        // Not approved by the seed: its runs started alone wait for me.
        const digest = of("script:weekly-digest")
        assert.isDefined(digest)
        assert.strictEqual(keyOf(digest?.waitsAlone), "scripts.guard.waitsAlone")
        // Its input, as its script.json declares it.
        assert.deepStrictEqual(
          digest?.inputs.map((one) => one.name),
          ["since"],
        )

        // The scripts `ready` approves do not wait.
        const approved = of("script:summarize")
        assert.isDefined(approved)
        assert.isUndefined(approved?.waitsAlone)

        // The agent is listed, and works on a workspace: no target of a kind of its own.
        const agent = of("agent:tidy-the-changelog")
        assert.isDefined(agent)
        assert.isUndefined(agent?.waitsAlone)
      }).pipe(
        Effect.provide(SandboxTestApp({ project: PROJECT, seed: "schedules" })),
        Effect.scoped,
        Effect.scoped,
        Effect.provide(NodeServices.layer),
      ),
  )
})
