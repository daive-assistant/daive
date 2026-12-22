import {
  Allow,
  Annotation,
  Answer,
  BlockAnchor,
  blockAnchorFields,
  followBlock,
  isTextKey,
  ME_GRANT,
  type PermissionRequest,
  planBlocksOf,
  planPartsOf,
  planTextOf,
  type Refused,
  reviewHeaderOf,
} from "@daive/sdk/contracts"
import { assert, describe, layer, vi } from "@effect/vitest"
import { Effect } from "effect"
import {
  FIRST_PLAN,
  SECOND_PLAN,
} from "../../../src/server/sessions/adapters/scripted/conversations/index.ts"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { eventually, first } from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"

vi.setConfig({ testTimeout: 30_000 })

/** A folder that exists, for sessions to work in: a plan needs no checkout. */
const FOLDER = SESSION_FOLDER

/** The request of `session` that waits now, once it is one of `tool`. */
const waitingFor = (session: string, tool: string, not: string | null = null) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const held = yield* eventually(sessions.get(session), (one) =>
      one.pending.some((request) => request.tool === tool && request.id !== not),
    )
    const request = held.pending.find((one) => one.tool === tool && one.id !== not)
    assert.isDefined(request, `${session} waits on ${tool}`)
    return request as PermissionRequest
  })

/** The blocks of the plan `request` proposes, as its card draws them. */
const blocksOf = (request: PermissionRequest) =>
  planBlocksOf(planPartsOf(planTextOf(request.input)).body)

/** A note on the block `index` of the plan `request`. */
const blockNote = (id: string, request: PermissionRequest, index: number, body: string) =>
  new Annotation({
    id,
    anchor: new BlockAnchor(blockAnchorFields(request.id, blocksOf(request), index)),
    body,
    suggestion: null,
    createdAt: 1,
    updatedAt: 1,
  })

/** What the session `session` was told when its request `request` was answered. */
const resultOf = (session: string, request: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const entry = yield* first(
      client.WatchSession({ id: session }),
      ({ event }) => event._tag === "ToolResult" && event.id === request,
    )
    return entry.event._tag === "ToolResult" ? entry.event.text : ""
  })

const keyOf = (failure: { readonly _tag: string }) =>
  failure._tag === "Refused" && isTextKey((failure as Refused).message)
    ? ((failure as Refused).message as { readonly key: string }).key
    : null

layer(TestApp(), { excludeTestServices: true })("my notes on a plan", (it) => {
  describe("with the conversation asks", () => {
    it.effect("keeps planning with two notes: a Deny whose reason quotes both blocks", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id, text: "/conversation asks" })
        const first = yield* waitingFor(id, "Bash")
        yield* client.AnswerPermission({ id, requestId: first.id, decision: new Allow() })
        const second = yield* waitingFor(id, "Bash", first.id)
        yield* client.AnswerPermission({ id, requestId: second.id, decision: new Allow() })
        const question = yield* waitingFor(id, "AskUserQuestion")
        yield* client.AnswerPermission({
          id,
          requestId: question.id,
          decision: new Answer({
            answers: {
              "Which branch should I start from?": "main",
              "What should I include in the merge request?": "Tests",
            },
          }),
        })
        const plan = yield* waitingFor(id, "ExitPlanMode")
        const blocks = blocksOf(plan)
        assert.lengthOf(blocks, 4)

        // A note on a request that is no plan waiting is refused.
        const elsewhere = yield* Effect.flip(
          client.SaveReviewNote({
            session: id,
            note: new Annotation({
              ...blockNote("note-gone-1", plan, 0, "No."),
              anchor: new BlockAnchor({ ...blockAnchorFields("nope", blocks, 0) }),
            }),
          }),
        )
        assert.strictEqual(keyOf(elsewhere), "core.reviews.planGone")

        yield* client.SaveReviewNote({
          session: id,
          note: blockNote("note-test-2", plan, 2, "Write the failing test first."),
        })
        yield* client.SaveReviewNote({
          session: id,
          note: blockNote("note-branch-1", plan, 0, "Name it fix/invoice-rounding."),
        })
        const drafted = yield* client.ReadPlanReview({ session: id, request: plan.id })
        assert.deepStrictEqual(
          drafted.notes.map(({ note, place }) => [note.id, place]),
          [
            ["note-test-2", { _tag: "Here", start: 3, end: 3, near: false }],
            ["note-branch-1", { _tag: "Here", start: 1, end: 1, near: false }],
          ],
        )
        assert.isNull(drafted.previous)

        const round = yield* client.SendPlanReview({
          session: id,
          request: plan.id,
          reply: "Keep it small.",
        })
        assert.strictEqual(round.kind, "plan")
        assert.deepStrictEqual(
          round.notes.map((one) => [one.n, one.note.id]),
          [
            [1, "note-branch-1"],
            [2, "note-test-2"],
          ],
        )
        assert.isNotNull(round.deliveredAt)

        const told = yield* resultOf(id, plan.id)
        const reason = told.slice(told.indexOf("<review"))
        assert.deepStrictEqual(reviewHeaderOf(reason), {
          id: round.id,
          round: round.number,
          notes: 2,
          files: 0,
        })
        assert.include(told, blocks[0] ?? "")
        assert.include(told, blocks[2] ?? "")
        assert.include(told, "Write the failing test first.")
        assert.include(told, "Overall: Keep it small.")

        // The plan no longer waits: its notes are gone with it, and a second answer is refused.
        const after = yield* client.ReadPlanReview({ session: id, request: plan.id })
        assert.lengthOf(after.notes, 0)
        const again = yield* Effect.flip(
          client.SendPlanReview({ session: id, request: plan.id, reply: "" }),
        )
        assert.strictEqual(keyOf(again), "core.reviews.planGone")
      }),
    )
  })

  describe("with a conversation of two plans", () => {
    it.effect(
      "shows the second plan my last notes, the first plan's text, and where each went",
      () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
          const nothing = yield* Effect.flip(
            client.SendPlanReview({ session: id, request: "none", reply: "" }),
          )
          assert.strictEqual(keyOf(nothing), "core.reviews.planGone")
          yield* client.SendToSession({ id, text: "/conversation plan-twice" })
          const plan = yield* waitingFor(id, "ExitPlanMode")
          const empty = yield* Effect.flip(
            client.SendPlanReview({ session: id, request: plan.id, reply: "" }),
          )
          assert.strictEqual(keyOf(empty), "core.reviews.nothingToSend")
          yield* client.SaveReviewNote({
            session: id,
            note: blockNote("note-round-1", plan, 1, "Round once, after VAT."),
          })
          yield* client.SaveReviewNote({
            session: id,
            note: blockNote("note-run-02", plan, 2, "Run the whole suite."),
          })
          yield* client.SendPlanReview({ session: id, request: plan.id, reply: "" })

          const next = yield* waitingFor(id, "ExitPlanMode", plan.id)
          const review = yield* client.ReadPlanReview({ session: id, request: next.id })
          assert.lengthOf(review.notes, 0)
          assert.strictEqual(review.previous?.plan, FIRST_PLAN)
          assert.strictEqual(planTextOf(next.input), SECOND_PLAN)
          const now = blocksOf(next)
          const places = (review.previous?.round.notes ?? []).map((one) =>
            one.from?._tag === "Block" ? followBlock(one.from, now) : null,
          )
          assert.deepStrictEqual(places, [
            {
              _tag: "Changed",
              start: 2,
              end: 2,
              now: ["2. Write the failing test first, with 3 lines at 0.333."],
            },
            { _tag: "Here", start: 4, end: 4, near: true },
          ])
        }),
    )
  })
})
