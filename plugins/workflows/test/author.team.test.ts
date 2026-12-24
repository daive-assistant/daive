import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { coreClient, pluginClient, until } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  newDraftId,
  type SessionEntry,
  subjectKey,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { REVIEW_THEN_ASK, REVIEW_THEN_ASK_MORE } from "../src/sandbox/index.ts"
import type { WorkflowDocument } from "../src/shared/document.ts"
import { WorkflowsPlugin } from "../src/shared/plugin.ts"
import type { BenchState } from "../src/shared/rpcs.ts"
import { changedSteps } from "../src/web/model/author.ts"
import { ended, homeOf, launch, MERGE_REQUEST, onReady } from "./fixtures/sandbox.ts"

/** What a check of the workflow told Claude. */
interface Checked {
  readonly file: string
  readonly readable: boolean
  readonly problems: ReadonlyArray<{ readonly at?: string; readonly message: string }>
}

const same = (a: WorkflowDocument | null, b: WorkflowDocument) =>
  a !== null && JSON.stringify(a) === JSON.stringify(b)

/** What `read_last_try` told Claude. */
interface LastTry {
  readonly step: string
  readonly ran: boolean
  readonly gave?: Readonly<Record<string, unknown>>
}

/**
 * Sends `text` to the session `session`, and gives what Claude's tools returned in its answer (the
 * entries after `after`), with the last entry's `seq`.
 */
const answer = (session: string, text: string, after: number) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SendToSession({ id: session, text })
    const entries = yield* core.WatchSession({ id: session }).pipe(
      Stream.filter((entry: SessionEntry) => entry.seq > after),
      Stream.takeUntil((entry: SessionEntry) => entry.event._tag === "TurnFinished"),
      Stream.runCollect,
      Effect.timeout("30 seconds"),
    )
    const results = <A>(mark: string) =>
      [...entries].flatMap(({ event }) =>
        event._tag === "ToolResult" && event.text.includes(mark)
          ? [JSON.parse(event.text) as A]
          : [],
      )
    return {
      checks: results<Checked>('"readable"'),
      lastTry: results<LastTry>('"ran"'),
      seq: [...entries].at(-1)?.seq ?? after,
    }
  })

/** `agent:review` in the catalog: the agent Claude writes a step of. */
const reviewOffered = Effect.gen(function* () {
  const core = yield* coreClient
  yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === "agent:review"),
  )
})

describe("Claude writes a workflow with me, beside the bench", () => {
  it.live(
    "in a played conversation, the cards it changes flash and the check is green",
    () =>
      onReady(
        Effect.gen(function* () {
          const workflows = yield* pluginClient(WorkflowsPlugin)
          yield* reviewOffered

          // Without a draft, Claude has nothing to write in.
          const refused = yield* Effect.flip(workflows.OpenAuthor({ draft: null }))
          assert.strictEqual(refused._tag, "Refused")

          // « New »: my first message to Claude makes the draft, then opens it beside.
          const { id } = yield* workflows.OpenBench({
            id: newDraftId(Date.now(), Math.random()),
            from: { _tag: "Nothing" },
          })
          const { session } = yield* workflows.OpenAuthor({ draft: id, title: "Claude" })
          // Asked again, the same conversation.
          const again = yield* workflows.OpenAuthor({ draft: id })
          assert.strictEqual(again.session, session)

          const firstAnswer = yield* answer(session, "Review the merge request, then ask me.", -1)
          // The empty draft has a problem; what Claude wrote has none.
          assert.deepStrictEqual(
            firstAnswer.checks.map((one) => one.problems.length),
            [1, 0],
          )
          const shown = yield* until(
            workflows.WatchBench({ id }),
            (state: BenchState) =>
              state._tag === "Bench" && same(state.entry.document, REVIEW_THEN_ASK),
          )
          const first = shown._tag === "Bench" ? shown.entry.document : null
          if (first === null) return yield* Effect.die("the bench has no document")
          assert.deepStrictEqual(shown._tag === "Bench" ? shown.entry.issues : null, [])
          // From the empty bench, the step it wrote flashes.
          assert.deepStrictEqual(changedSteps({ ...first, steps: [] }, first), ["review"])

          const secondAnswer = yield* answer(session, "Add a question after it.", firstAnswer.seq)
          // Nothing was tried yet: Claude reads that the review has not run.
          assert.deepInclude(secondAnswer.lastTry[0] ?? {}, { step: "review", ran: false })
          assert.deepStrictEqual(
            secondAnswer.checks.map((one) => one.problems.length),
            [0],
          )
          const next = yield* until(
            workflows.WatchBench({ id }),
            (state: BenchState) =>
              state._tag === "Bench" && same(state.entry.document, REVIEW_THEN_ASK_MORE),
          )
          const second = next._tag === "Bench" ? next.entry.document : null
          if (second === null) return yield* Effect.die("the bench has no document")
          // Only the card it added flashes: the review stays as it was.
          assert.deepStrictEqual(changedSteps(first, second), ["confirm"])
        }),
      ),
    60_000,
  )

  it.live(
    "Claude reads what a step gave in my last try",
    () =>
      onReady(
        Effect.gen(function* () {
          const workflows = yield* pluginClient(WorkflowsPlugin)
          const home = yield* homeOf
          // My own agent, which the scripted Claude Code answers by itself: the step `review`.
          mkdirSync(join(home, "authored", "agents"), { recursive: true })
          writeFileSync(
            join(home, "authored", "agents", "gather.json"),
            JSON.stringify({
              version: 1,
              name: "gather",
              label: "gather",
              description: "My agent gather.",
              instructions: "Gather what the merge request says.",
              autonomy: "ask",
              inputs: [
                { name: "focus", type: "string", label: { literal: "Focus" }, required: false },
              ],
              bindings: [{ kind: MERGE_REQUEST.kind }],
              effects: "read",
            }),
          )
          const core = yield* coreClient
          yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
            it.launchables.some((one) => subjectKey(one.subject) === "agent:gather"),
          )
          const { id } = yield* workflows.OpenBench({
            id: newDraftId(Date.now(), Math.random()),
            from: { _tag: "Nothing" },
          })
          const bench = yield* until(
            workflows.WatchBench({ id }),
            (state: BenchState) => state._tag === "Bench",
          )
          yield* workflows.WriteBench({
            id,
            document: {
              ...REVIEW_THEN_ASK,
              steps: [
                { id: "review", kind: "action", action: "agent:gather", inputs: { focus: "all" } },
              ],
            },
            base: bench._tag === "Bench" ? bench.entry.digest : null,
          })
          // I try it from the bench, on team/api!42.
          const tried = yield* ended(
            yield* launch(id, { run: null, adopt: {}, until: null, items: 1 }, true),
          )
          assert.strictEqual(tried.status, "succeeded", JSON.stringify(tried.error))

          const { session } = yield* workflows.OpenAuthor({ draft: id })
          const first = yield* answer(session, "Review the merge request, then ask me.", -1)
          const second = yield* answer(session, "Add a question after it.", first.seq)
          const read = second.lastTry[0]
          assert.deepInclude(read ?? {}, { step: "review", ran: true })
          assert.isObject(read?.gave)
        }),
      ),
    60_000,
  )
})
