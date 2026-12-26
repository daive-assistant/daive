import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, sandboxClient, until } from "@daive/sandbox/testing"
import type { PermissionGroup, PermissionHolder } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect } from "effect"
import { READY_FOR_REVIEW } from "../src/sandbox/index.ts"

// The real app and real processes of Node: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

/** The team's project: every plugin that gives a book to Settings › Permissions. */
const PROJECT = fileURLToPath(new URL("../../../examples/team", import.meta.url))

const onReady = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

type Values = Readonly<Record<string, string>>

const valuesOf = (holder: PermissionHolder): Values =>
  Object.fromEntries(holder.permissions.map((one) => [one.id, one.value]))

/** The holder of `book` that `when` accepts, once the page shows it. */
const holderWhen = (book: string, when: (one: PermissionHolder) => boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const groups = yield* until(core.WatchPermissions(), (all: ReadonlyArray<PermissionGroup>) =>
      all.some((one) => one.book === book && one.holders.some(when)),
    )
    const group = groups.find((one) => one.book === book)
    const holder = group?.holders.find(when)
    if (group === undefined || holder === undefined) return yield* Effect.die("No such holder.")
    return { owner: group.owner, holder }
  })

/** Sets `values` as my page does, then the holder once it shows them. */
const set = (book: string, id: string, values: Values) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const { owner, holder } = yield* holderWhen(
      book,
      (one) => one.id === id && Object.keys(values).every((key) => key in valuesOf(one)),
    )
    yield* core.SetPermissions({ owner, book, holder: id, digest: holder.digest, values })
    return yield* holderWhen(
      book,
      (one) =>
        one.id === id &&
        Object.entries(values).every(([key, value]) => valuesOf(one)[key] === value),
    )
  })

describe("Settings › Permissions on the team's sandbox", () => {
  it.live("a script's writes: kept in its script.json, and approved as I set them", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
        const name = READY_FOR_REVIEW.name
        const declared = () =>
          JSON.parse(readFileSync(join(home, "authored", "scripts", name, "script.json"), "utf8"))
            .writes

        // It declares two of the three writes its code imports.
        const { holder } = yield* holderWhen(
          "scripts",
          (one) => one.id === name && one.permissions.length === 3,
        )
        assert.deepStrictEqual(valuesOf(holder), {
          "gitlab.add_labels": "auto",
          "gitlab.add_reviewers": "ask",
          "gitlab.post_comment": "auto",
        })
        assert.isUndefined(holder.review)

        const all = yield* set("scripts", name, { "gitlab.add_reviewers": "auto" })
        assert.sameMembers(declared(), [
          "gitlab.add_labels",
          "gitlab.post_comment",
          "gitlab.add_reviewers",
        ])
        // Still as I approved it: nothing to review.
        assert.isUndefined(all.holder.review)

        // On what I read before: refused, and nothing changes.
        const stale = yield* Effect.flip(
          core.SetPermissions({
            owner: "scripts",
            book: "scripts",
            holder: name,
            digest: holder.digest,
            values: { "gitlab.add_labels": "ask" },
          }),
        )
        assert.strictEqual(stale._tag, "Refused")

        yield* set("scripts", name, {
          "gitlab.add_labels": "ask",
          "gitlab.add_reviewers": "ask",
          "gitlab.post_comment": "ask",
        })
        assert.isUndefined(declared())
      }),
    ),
  )

  it.live("a workflow's writes, an agent's autonomy, and a tool Claude calls", () =>
    onReady(
      Effect.gen(function* () {
        const workflow = yield* holderWhen("workflows", (one) => one.permissions.length > 0)
        const write = workflow.holder.permissions[0]?.id ?? ""
        const allowed = yield* set("workflows", workflow.holder.id, { [write]: "auto" })
        assert.isUndefined(allowed.holder.review, "approved as it is, as a save of its editor")
        yield* set("workflows", workflow.holder.id, { [write]: "ask" })

        const agent = yield* holderWhen("agents", (one) => valuesOf(one).autonomy === "ask")
        yield* set("agents", agent.holder.id, { autonomy: "plan" })

        const tool = yield* holderWhen(
          "tools",
          (one) =>
            one.review === undefined &&
            one.permissions.some((it) => it.locked === undefined && it.value === "auto"),
        )
        const call = tool.holder.permissions[0]?.id ?? ""
        const asks = yield* set("tools", tool.holder.id, { [call]: "ask" })
        assert.isUndefined(asks.holder.review, "still as I accepted it")
      }),
    ),
  )
})
