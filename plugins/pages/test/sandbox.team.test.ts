import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, textKeyOf, until } from "@daive/sandbox/testing"
import { isEnded, NO_CHOICES, newDraftId, plan, type Run } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Schedule } from "effect"
import { KINDS, LONGEST, MERGE_REQUEST, TELL, TELL_ABOUT } from "../src/sandbox/index.ts"
import { PagesPlugin } from "../src/shared/index.ts"

vi.setConfig({ testTimeout: 120_000 })

const PROJECT = fileURLToPath(new URL("./fixtures/team", import.meta.url))
const onReady = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })),
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

const seeded = Effect.gen(function* () {
  const pages = yield* pluginClient(PagesPlugin)
  return yield* until(
    pages.WatchPages(),
    (state) => state.pages.length === 3 && state.pages.every((one) => one.issues.length === 0),
  )
})

/** Launches the script `name` as the page does, and waits for its end. */
const ran = (name: string, inputs: Run["request"]["inputs"]) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const snapshot = yield* until(core.WatchCatalog(), (all) =>
      all.launchables.some((one) => one.subject.name === name && one.issues.length === 0),
    )
    const launchable = snapshot.launchables.find((one) => one.subject.name === name)
    if (launchable === undefined) return yield* Effect.die("not launchable")
    const planned = plan({
      launchable,
      targets: [],
      kinds: snapshot.targetKinds,
      // On nothing: a page asks for no workspace, which its script does not need.
      workspaces: [],
      reads: {},
      choices: { ...NO_CHOICES, inputs },
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const { run } = yield* core.Launch({ request: planned.request })
    return yield* until(core.WatchRun({ id: run.id }), (one) => isEnded(one.status))
  })

describe("Pages in the team's sandbox", () => {
  it.live("has a page of each sort, whose views compile, and whose script ends or fails", () =>
    onReady(
      Effect.gen(function* () {
        const state = yield* seeded
        assert.deepStrictEqual(state.pages.map((one) => one.name).toSorted(), [
          TELL_ABOUT,
          TELL,
          KINDS,
        ])
        const pages = yield* pluginClient(PagesPlugin)
        for (const { name, view } of state.pages) {
          const made = yield* pages.ListView({ name, digest: view?.digest ?? "" })
          assert.strictEqual(made._tag, "Compiled", name)
        }
        const done = yield* ran(TELL, { what: "The login page moved", act: true })
        assert.strictEqual(done.status, "succeeded")
        assert.include(done.outputs.message, "The login page moved")
        const failed = yield* ran(TELL, { what: "x".repeat(LONGEST + 1) })
        assert.strictEqual(failed.status, "failed")
        assert.include(JSON.stringify(failed.error), `${LONGEST} characters at most`)
      }),
    ),
  )

  it.live("fills a page in from the merge request it opens on, and from no other kind", () =>
    onReady(
      Effect.gen(function* () {
        yield* seeded
        const pages = yield* pluginClient(PagesPlugin)
        const core = yield* coreClient
        // Once the fake GitLab has been read a first time.
        const [found] = yield* core.ListParsedTargets({ text: "team/api!42" }).pipe(
          Effect.catch(() => Effect.succeed([])),
          Effect.repeat({
            until: (all) => all.length > 0,
            schedule: Schedule.spaced("200 millis"),
            times: 100,
          }),
        )
        if (found === undefined) return yield* Effect.die("GitLab was not read")
        const target = found.ref
        const given = yield* pages.ListPrefill({ name: TELL_ABOUT, target })
        assert.strictEqual(target.kind, MERGE_REQUEST)
        assert.strictEqual(given.target.label, "team/api!42")
        assert.isAbove(String(given.values.what).length, 0)
        assert.strictEqual(given.values.what, found.title)
        const elsewhere = yield* Effect.flip(pages.ListPrefill({ name: TELL, target }))
        assert.strictEqual(textKeyOf(elsewhere), "pages.refused.target")
      }),
    ),
  )

  it.live("Claude writes a page from my words, and changes it once saved", () =>
    onReady(
      Effect.gen(function* () {
        yield* seeded
        const pages = yield* pluginClient(PagesPlugin)
        const core = yield* coreClient
        const id = newDraftId(Date.now(), Math.random())
        const { session } = yield* pages.CreateWithClaude({ id, words: "Write a release note" })
        const ready = yield* until(
          pages.WatchDraft({ id }),
          (one) => one._tag === "Draft" && one.issues.length === 0,
        )
        assert.isTrue(ready._tag === "Draft" && ready.view?.own && ready.script?.own)
        const idle = until(core.WatchSessions(), (all) =>
          all.some((one) => one.id === session && one.status === "idle"),
        )
        yield* idle
        yield* pages.SaveDraft({ id, name: "release-note" })
        const { id: copy } = yield* pages.EditPage({ name: "release-note" })
        yield* idle
        yield* core.SendToSession({ id: session, text: "Say when a change is breaking" })
        yield* until(
          pages.WatchDraft({ id: copy }),
          (one) =>
            one._tag === "Draft" &&
            one.issues.length === 0 &&
            one.script?.script.inputs.some((it) => it.name === "breaking") === true,
        )
        yield* idle
        yield* pages.SaveDraft({ id: copy, name: "release-note" })
        const state = yield* until(pages.WatchPages(), (all) =>
          all.pages.some(
            (one) =>
              one.name === "release-note" &&
              one.script?.inputs.some((it) => it.name === "breaking") === true,
          ),
        )
        assert.deepStrictEqual(state.pages.find((one) => one.name === "release-note")?.issues, [])
      }),
    ),
  )
})
