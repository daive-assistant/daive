import {
  Annotation,
  AttentionMessages,
  FileAnchor,
  LinesAnchor,
  ME_GRANT,
  reviewHeaderOf,
  type SessionReview,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { GitRunner } from "../../../src/server/workspaces/index.ts"
import { coreClient, HeldSessions, Scripted, TestApp } from "../../../src/testing/index.ts"
import { eventually, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { commit, makeRepo, write } from "../workspaces/repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

const INVOICE = [
  "export const total = (lines) => {",
  "  const net = sum(lines)",
  "  const cents = Math.round(net * 1.2)",
  "  return cents",
  "}",
]

/** The cue the first turn of `reviewWaits` holds on, before it rewrites the invoice. */
const WRITE_NOW = "review-write-now"

/** A turn that holds, then rewrites line 2 of the invoice; the next turn answers the review. */
const REVIEW_WAITS = conversation("reviewWaits", {
  turns: [
    [
      step.waitCue({ name: WRITE_NOW }),
      step.writeFile(
        "src/invoice.ts",
        `${INVOICE.map((line, index) => (index === 1 ? "  const net = lines.reduce(add, 0)" : line)).join("\n")}\n`,
      ),
      step.say("I rewrote the sum."),
    ],
    [step.say("#1: done")],
  ],
})

/** A first turn, in the sub-folder `src` the session works in, that writes one file there. */
const IN_SUB_FOLDER = conversation("reviewInSubFolder", {
  turns: [[step.writeFile("billing.ts", "export const vat = 0.2\n"), step.say("Done.")]],
})

/**
 * A turn that changes the committed invoice and adds `src/a.ts`, a new file whose path sorts
 * before it; the next turn answers the review.
 */
const NEW_BEFORE_CHANGED = conversation("reviewNewBeforeChanged", {
  turns: [
    [
      step.writeFile("src/a.ts", "export const a = 1\n"),
      step.writeFile("src/invoice.ts", `${INVOICE.join("\n")}\n// rounded once\n`),
      step.say("Done."),
    ],
    [step.say("#1: done\n#2: done")],
  ],
})

/**
 * A repository `api` under `root`, committed with the invoice, then changed by Claude: the invoice
 * edited, a test file added. Its folder, resolved.
 */
const repoAt = (root: string) =>
  Effect.gen(function* () {
    const { repo } = yield* makeRepo(root, "api")
    yield* commit(repo, { "src/invoice.ts": `${INVOICE.join("\n")}\n` })
    yield* write(repo, {
      "src/invoice.ts": `${INVOICE.map((line, index) => (index === 2 ? "  const cents = Math.round(net * (1 + vat))" : line)).join("\n")}\n`,
      "src/invoice.test.ts": "test('total', () => {})\n",
    })
    return repo
  }).pipe(Effect.provide(WorkspacePortsAt(root)))

/** A note on lines `start` to `end` of `path`, quoting what the file holds. */
const linesNote = (
  id: string,
  path: string,
  start: number,
  quote: ReadonlyArray<string>,
  body = "Look again.",
  before: ReadonlyArray<string> = [],
) =>
  new Annotation({
    id,
    anchor: new LinesAnchor({
      path,
      side: "new",
      start,
      end: start + quote.length - 1,
      quote,
      before,
      after: [],
    }),
    body,
    suggestion: null,
    createdAt: 1,
    updatedAt: 1,
  })

const fileNote = (id: string, path: string, body = "Split this file.") =>
  new Annotation({
    id,
    anchor: new FileAnchor({ path }),
    body,
    suggestion: null,
    createdAt: 1,
    updatedAt: 1,
  })

/** The review of `session` against HEAD. */
const reviewOf = (session: string) =>
  Effect.flatMap(coreClient, (client) => client.ReadSessionReview({ session, base: "all" }))

/** The review of `session` once `when` holds of it. */
const reviewWhen = (session: string, when: (review: SessionReview) => boolean) =>
  eventually(reviewOf(session), when)

/** The first message of mine in the conversation of `session`. */
const firstMessage = (session: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const entry = yield* first(
      client.WatchSession({ id: session }),
      ({ event }) => event._tag === "UserMessage",
    )
    return entry.event._tag === "UserMessage" ? entry.event.text : ""
  })

/** Waits until the scripted Claude waits on `cue`. */
const waitingOn = (cue: string) =>
  Effect.gen(function* () {
    const hub = yield* Scripted
    while (!hub.waitedFor.includes(cue)) yield* Effect.sleep("5 millis")
  })

/** A test on a repository of its own, the app's home beside it. */
const withRepo = <A, E, R>(test: (repo: string, home: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-review-" }))
    const repo = yield* repoAt(root)
    return yield* test(repo, `${root}/home`)
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

describe("my review of a session", () => {
  it.live("keeps notes as a draft, read back placed, and refuses what cannot be one", () =>
    withRepo((repo, home) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const fs = yield* FileSystem.FileSystem
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: `${repo}/src` })

        const empty = yield* reviewOf(id)
        assert.deepStrictEqual(empty.base, { used: "head", at: null, rewritten: false })
        // From the top of the checkout, though the session works in a sub-folder.
        assert.deepStrictEqual(empty.diff.files.map((file) => file.path).toSorted(), [
          "src/invoice.test.ts",
          "src/invoice.ts",
        ])
        assert.deepStrictEqual(empty.draft, { notes: [], summary: "" })

        yield* client.SaveReviewNote({
          session: id,
          note: linesNote("note-0001", "src/invoice.ts", 3, [
            "  const cents = Math.round(net * (1 + vat))",
          ]),
        })
        yield* client.SaveReviewSummary({ session: id, text: "Keep the API." })
        const saved = yield* reviewOf(id)
        assert.strictEqual(saved.draft.summary, "Keep the API.")
        assert.deepStrictEqual(
          saved.draft.notes.map(({ note, place }) => [note.id, place]),
          [["note-0001", { _tag: "Here", start: 3, end: 3, near: false }]],
        )
        // Written by note, again by its id.
        yield* client.SaveReviewNote({
          session: id,
          note: linesNote("note-0001", "src/invoice.ts", 3, ["  gone()"], "Changed my mind."),
        })
        const again = yield* reviewOf(id)
        assert.strictEqual(again.draft.notes.length, 1)
        assert.strictEqual(again.draft.notes[0]?.note.body, "Changed my mind.")
        assert.strictEqual(again.draft.notes[0]?.place._tag, "Gone")
        yield* client.RemoveReviewNote({ session: id, note: "note-0001" })
        assert.deepStrictEqual((yield* reviewOf(id)).draft.notes, [])

        // A hundred notes at most.
        for (let index = 0; index < 100; index++) {
          yield* client.SaveReviewNote({
            session: id,
            note: fileNote(`many-${String(index).padStart(4, "0")}`, "src/invoice.ts"),
          })
        }
        const tooMany = yield* Effect.flip(
          client.SaveReviewNote({ session: id, note: fileNote("many-0100", "src/invoice.ts") }),
        )
        assert.strictEqual(keyOf(tooMany), "core.reviews.tooManyNotes")
        yield* client.DiscardReview({ session: id })
        assert.deepStrictEqual((yield* reviewOf(id)).draft, { notes: [], summary: "" })

        // Nothing outside the checkout: a path that climbs, or a link that leads out.
        const climbs = yield* Effect.flip(
          client.SaveReviewNote({ session: id, note: fileNote("outside-1", "../x") }),
        )
        assert.strictEqual(keyOf(climbs), "core.reviews.outsideFolder")
        const outside = yield* fs.makeTempDirectoryScoped({ prefix: "daive-outside-" })
        yield* fs.writeFileString(`${outside}/secret.txt`, "secret\n")
        yield* fs.symlink(`${outside}/secret.txt`, `${repo}/src/link.txt`)
        const linked = yield* Effect.flip(
          client.SaveReviewNote({ session: id, note: fileNote("outside-2", "src/link.txt") }),
        )
        assert.strictEqual(keyOf(linked), "core.reviews.outsideFolder")
        // Its quote holds one line per line it names.
        const mismatch = yield* Effect.flip(
          client.SaveReviewNote({
            session: id,
            note: new Annotation({
              ...linesNote("mismatch-1", "src/invoice.ts", 2, ["a"]),
              anchor: new LinesAnchor({
                path: "src/invoice.ts",
                side: "new",
                start: 2,
                end: 4,
                quote: ["a"],
                before: [],
                after: [],
              }),
            }),
          }),
        )
        assert.strictEqual(keyOf(mismatch), "core.reviews.linesMismatch")
        // A session Daive does not hold has no review.
        const unknown = yield* Effect.flip(reviewOf("no-such-session"))
        assert.strictEqual(keyOf(unknown), "core.sessions.unknown")
        // Its file is the person's alone.
        const mode = (yield* fs.stat(`${home}/reviews/${id}.json`)).mode & 0o777
        assert.strictEqual(mode.toString(8), "600")
      }).pipe(Effect.provide(TestApp({ home }))),
    ),
  )

  it.live("sends one message that starts with its header, delivered then answered", () =>
    withRepo((repo, home) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: repo })
        const nothing = yield* Effect.flip(
          client.SendReview({ session: id, base: "all", tree: null }),
        )
        assert.strictEqual(keyOf(nothing), "core.reviews.nothingToSend")

        yield* client.SaveReviewNote({
          session: id,
          note: linesNote("send-0002", "src/invoice.ts", 3, [
            "  const cents = Math.round(net * (1 + vat))",
          ]),
        })
        yield* client.SaveReviewNote({ session: id, note: fileNote("send-0001", "src/invoice.ts") })
        yield* client.SaveReviewNote({
          session: id,
          note: fileNote("send-0003", "src/invoice.test.ts", "Test the rounding."),
        })
        const round = yield* client.SendReview({ session: id, base: "all", tree: null })
        assert.strictEqual(round.number, 1)
        assert.match(round.id, /^rv_[0-9a-z]{10}$/)
        // In the order of the list of files (the changed, then the new), a whole file first.
        assert.deepStrictEqual(
          round.notes.map((one) => [one.n, one.note.id]),
          [
            [1, "send-0001"],
            [2, "send-0002"],
            [3, "send-0003"],
          ],
        )

        const message = yield* firstMessage(id)
        assert.deepStrictEqual(reviewHeaderOf(message), {
          id: round.id,
          round: 1,
          notes: 3,
          files: 2,
        })
        assert.include(message, "  const cents = Math.round(net * (1 + vat))")

        const answered = yield* reviewWhen(
          id,
          (review) => review.rounds[0]?.round.answeredAt !== null,
        )
        const [kept] = answered.rounds
        assert.strictEqual(kept?.delivery, "delivered")
        assert.isNotNull(kept?.round.deliveredAt)
        assert.deepStrictEqual(answered.draft, { notes: [], summary: "" })
        // Every note of a delivered round is placed on the file of today.
        assert.deepStrictEqual(Object.keys(kept?.now ?? {}).toSorted(), ["1", "2", "3"])
        const restored = yield* Effect.flip(
          client.RestoreReviewRound({ session: id, round: round.id }),
        )
        assert.strictEqual(keyOf(restored), "core.reviews.roundDelivered")
      }).pipe(Effect.provide(TestApp({ home }))),
    ),
  )

  it.live("waits in the queue during a turn; stopped, it is lost and gives its notes back", () =>
    withRepo((repo, home) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: repo })
        yield* client.SendToSession({ id, text: "hang" })
        yield* waitingOn("hang")
        yield* client.SaveReviewNote({ session: id, note: fileNote("queued-01", "src/invoice.ts") })
        const round = yield* client.SendReview({ session: id, base: "all", tree: null })
        const queued = yield* reviewOf(id)
        assert.strictEqual(queued.rounds[0]?.delivery, "queued")
        const busy = yield* Effect.flip(client.RestoreReviewRound({ session: id, round: round.id }))
        assert.strictEqual(keyOf(busy), "core.reviews.roundQueued")

        // Stop drops what waited: the review never reached Claude.
        yield* client.InterruptSession({ id })
        const lost = yield* reviewWhen(id, (review) => review.rounds[0]?.delivery === "lost")
        assert.strictEqual(lost.rounds[0]?.delivery, "lost")
        assert.deepStrictEqual(lost.draft.notes, [])

        yield* client.RestoreReviewRound({ session: id, round: round.id })
        const back = yield* reviewOf(id)
        assert.deepStrictEqual(
          back.draft.notes.map(({ note }) => note.id),
          ["queued-01"],
        )
        assert.isNotNull(back.rounds[0]?.round.restoredAt)
      }).pipe(Effect.provide(TestApp({ home }))),
    ),
  )

  it.live("places a queued review on what Claude finds when it reads it", () =>
    withRepo((repo, home) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const hub = yield* Scripted
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: repo })
        yield* client.SendToSession({ id, text: "/conversation reviewWaits" })
        yield* waitingOn(WRITE_NOW)
        yield* client.SaveReviewNote({
          session: id,
          note: linesNote("follow-01", "src/invoice.ts", 2, ["  const net = sum(lines)"], "Sum.", [
            INVOICE[0] ?? "",
          ]),
        })
        yield* client.SendReview({ session: id, base: "all", tree: null })
        // The turn under way rewrites the lines before Claude reads the review.
        yield* hub.happen(WRITE_NOW)
        const delivered = yield* reviewWhen(
          id,
          (review) => review.rounds[0]?.round.answeredAt !== null,
        )
        const [kept] = delivered.rounds
        const from = kept?.round.notes[0]?.from
        assert.strictEqual(from?._tag, "Lines")
        assert.deepStrictEqual(from?._tag === "Lines" ? from.quote : [], [
          "  const net = lines.reduce(add, 0)",
        ])
        // What the turn before it wrote is no answer: the lines are as Claude found them.
        assert.deepStrictEqual(kept?.now["1"]?.place, {
          _tag: "Here",
          start: 2,
          end: 2,
          near: false,
        })
      }).pipe(Effect.provide(TestApp({ home, conversations: [REVIEW_WAITS] }))),
    ),
  )

  it.live("keeps its draft and its rounds, delivered and answered, across a restart", () =>
    withRepo((repo, home) =>
      Effect.gen(function* () {
        const daive = TestApp({ home })
        const { id, round } = yield* Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: repo })
          yield* client.SaveReviewNote({
            session: id,
            note: fileNote("restart-1", "src/invoice.ts"),
          })
          const round = yield* client.SendReview({ session: id, base: "all", tree: null })
          yield* reviewWhen(id, (review) => review.rounds[0]?.round.answeredAt !== null)
          yield* client.SaveReviewNote({
            session: id,
            note: fileNote("restart-2", "src/invoice.test.ts"),
          })
          return { id, round }
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const review = yield* reviewOf(id)
          assert.deepStrictEqual(
            review.draft.notes.map(({ note }) => note.id),
            ["restart-2"],
          )
          const [kept] = review.rounds
          assert.strictEqual(kept?.round.id, round.id)
          assert.strictEqual(kept?.delivery, "delivered")
          assert.isNotNull(kept?.round.answeredAt)
          // The conversation still opens on the review's message.
          const client = yield* coreClient
          const said = yield* client.WatchSession({ id }).pipe(Stream.take(1), Stream.runCollect)
          const [entry] = [...said]
          assert.strictEqual(
            entry?.event._tag === "UserMessage" ? reviewHeaderOf(entry.event.text)?.id : null,
            round.id,
          )
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )

  it.live("keeps what Claude said of each note across a restart", () =>
    withRepo((repo, home) =>
      Effect.gen(function* () {
        const daive = TestApp({ home })
        const id = yield* Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: repo })
          yield* client.SendToSession({ id, text: "/conversation review-loop" })
          const all = yield* eventually(
            client.ReadSessionReview({ session: id, base: "all" }),
            (review) => review.diff.files.length === 3,
          )
          yield* eventually(
            Effect.flatMap(HeldSessions, (sessions) => sessions.get(id)),
            (session) => session.status === "idle",
          )
          yield* client.SaveReviewNote({
            session: id,
            note: fileNote("claim-01", "src/api/invoices.ts", "Keep the public API."),
          })
          yield* client.SendReview({ session: id, base: "all", tree: all.tree })
          const answered = yield* reviewWhen(
            id,
            (review) => review.rounds[0]?.round.answeredAt !== null,
          )
          assert.strictEqual(answered.rounds[0]?.round.notes[0]?.claim?.said, "notDone")
          return id
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const review = yield* reviewOf(id)
          const claim = review.rounds[0]?.round.notes[0]?.claim
          assert.strictEqual(claim?.said, "notDone")
          assert.strictEqual(claim?.words, "the API is public")
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )

  it.live("numbers the notes in the order of the files the page showed", () =>
    withRepo((repo, home) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: repo })
        // What was there before the session is not its change.
        yield* Effect.flatMap(GitRunner, (git) =>
          git.run(repo, ["checkout", "--", "src/invoice.ts"]),
        )
        yield* client.SendToSession({ id, text: "/conversation reviewNewBeforeChanged" })
        const all = yield* eventually(
          client.ReadSessionReview({ session: id, base: "all" }),
          (review) => review.diff.files.length === 2,
        )
        yield* eventually(
          Effect.flatMap(HeldSessions, (sessions) => sessions.get(id)),
          (session) => session.status === "idle",
        )
        // The new file first, as the page lists them, though git status tells the tracked first.
        const shown = all.diff.files.map((file) => file.path)
        assert.deepStrictEqual(shown, ["src/a.ts", "src/invoice.ts"])
        yield* client.SaveReviewNote({ session: id, note: fileNote("order-01", "src/invoice.ts") })
        yield* client.SaveReviewNote({ session: id, note: fileNote("order-02", "src/a.ts") })
        const round = yield* client.SendReview({ session: id, base: "all", tree: all.tree })
        assert.deepStrictEqual(
          round.notes.map((one) => [
            one.n,
            one.note.anchor._tag === "File" ? one.note.anchor.path : "",
          ]),
          shown.map((path, index) => [index + 1, path]),
        )
      }).pipe(Effect.provide(TestApp({ home, conversations: [NEW_BEFORE_CHANGED] }))),
    ),
  )

  it.live("forgets at start the snapshots of a session gone, never another context's", () =>
    withRepo((_repo, home) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        // A session that went while Daive was down, with its review; a store another context keeps.
        const gone = "0b7e7d3e-5f0a-4c55-9b44-2f5d1c3a9e10"
        yield* fs.makeDirectory(`${home}/reviews`, { recursive: true })
        yield* fs.writeFileString(`${home}/reviews/${gone}.json`, "{}\n")
        for (const key of [gone, "checks-turn-1"]) {
          yield* fs.makeDirectory(`${home}/snapshots/${key}/objects`, { recursive: true })
        }
        yield* Effect.gen(function* () {
          yield* eventually(fs.exists(`${home}/snapshots/${gone}`), (exists) => !exists)
          assert.isFalse(yield* fs.exists(`${home}/snapshots/${gone}`))
          assert.isTrue(yield* fs.exists(`${home}/snapshots/checks-turn-1/objects`))
        }).pipe(Effect.provide(TestApp({ home })), Effect.scoped)
      }),
    ),
  )

  it.live(
    "takes the start from the top of the checkout when the session works in a sub-folder",
    () =>
      withRepo((repo, home) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const fs = yield* FileSystem.FileSystem
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: `${repo}/src`,
          })
          yield* client.SendToSession({ id, text: "/conversation reviewInSubFolder" })
          yield* eventually(
            Effect.flatMap(HeldSessions, (sessions) => sessions.get(id)),
            (session) => session.status === "idle",
          )
          // Written outside the session's sub-folder, after its start.
          yield* fs.writeFileString(`${repo}/docs.md`, "# Invoices\n")
          const all = yield* eventually(reviewOf(id), (review) => review.diff.files.length === 2)
          assert.strictEqual(all.base.used, "start")
          // From the top of the checkout; what was changed before the session is not its change.
          assert.deepStrictEqual(
            all.diff.files.map((file) => [file.path, file.status]).toSorted(),
            [
              ["docs.md", "A "],
              ["src/billing.ts", "A "],
            ],
          )
        }).pipe(Effect.provide(TestApp({ home, conversations: [IN_SUB_FOLDER] }))),
      ),
  )

  it.live("reads all changes since the first message, and since my last look", () =>
    withRepo((repo, home) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const fs = yield* FileSystem.FileSystem
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: repo })
        // Before the first message: no start, against HEAD.
        const before = yield* client.ReadSessionReview({ session: id, base: "all" })
        assert.strictEqual(before.base.used, "head")

        yield* client.SendToSession({ id, text: "/conversation review-loop" })
        const all = yield* eventually(
          client.ReadSessionReview({ session: id, base: "seen" }),
          (review) => review.diff.files.length === 3,
        )
        // Never looked: "seen" reads from the start, which was taken before Claude wrote.
        assert.strictEqual(all.base.used, "start")
        assert.isFalse(all.base.rewritten)
        assert.isNotNull(all.tree)
        // What was there before the session is not its change.
        assert.deepStrictEqual(all.diff.files.map((file) => [file.path, file.status]).toSorted(), [
          ["src/api/invoices.ts", "A "],
          ["src/billing/invoice.test.ts", "A "],
          ["src/billing/invoice.ts", "A "],
        ])
        // The first turn ended: a review now starts a turn at once.
        yield* eventually(
          Effect.flatMap(HeldSessions, (sessions) => sessions.get(id)),
          (session) => session.status === "idle",
        )

        // Written after the page showed `all.tree`: still new once I sent what I saw.
        yield* fs.writeFileString(`${repo}/late.txt`, "late\n")
        yield* client.SaveReviewNote({
          session: id,
          note: linesNote("loop-0001", "src/billing/invoice.ts", 11, [
            "  const cents = Math.round(net * (1 + 0.2))",
          ]),
        })
        yield* client.SaveReviewNote({
          session: id,
          note: fileNote("loop-0002", "src/billing/invoice.test.ts"),
        })
        yield* client.SendReview({ session: id, base: "seen", tree: all.tree })
        const answered = yield* reviewWhen(
          id,
          (review) => review.rounds[0]?.round.answeredAt !== null,
        )
        assert.isNotNull(answered.rounds[0]?.round.tree)
        // In the order of the files: #1 is the test, which Claude left; #2 the invoice, changed.
        assert.strictEqual(answered.rounds[0]?.now["1"]?.fileChanged, false)
        assert.strictEqual(answered.rounds[0]?.now["2"]?.fileChanged, true)

        const seen = yield* client.ReadSessionReview({ session: id, base: "seen" })
        assert.strictEqual(seen.base.used, "seen")
        assert.deepStrictEqual(seen.diff.files.map((file) => file.path).toSorted(), [
          "late.txt",
          "src/billing/invoice.ts",
        ])
        const changed = seen.diff.files.find((file) => file.path === "src/billing/invoice.ts")
        assert.include(changed?.patch ?? "", "+  const cents = Math.round(net * (1 + vatOf('FR')))")
        // All changes still holds the whole session.
        const whole = yield* client.ReadSessionReview({ session: id, base: "all" })
        assert.strictEqual(whole.base.used, "start")
        assert.strictEqual(whole.diff.files.length, 4)

        // Mark as seen: nothing new since.
        yield* client.MarkReviewSeen({ session: id, tree: seen.tree ?? "" })
        const nothing = yield* client.ReadSessionReview({ session: id, base: "seen" })
        assert.deepStrictEqual(nothing.diff.files, [])
        const unknown = yield* Effect.flip(
          client.MarkReviewSeen({ session: id, tree: "0".repeat(40) }),
        )
        assert.strictEqual(keyOf(unknown), "core.reviews.treeUnknown")

        // The repository holds nothing of Daive's: its refs and its index are its own.
        const refs = yield* Effect.flatMap(GitRunner, (git) => git.run(repo, ["for-each-ref"]))
        assert.notInclude(refs.stdout, "daive")
        assert.isTrue(yield* fs.exists(`${home}/snapshots/${id}/objects`))
        const mode = (yield* fs.stat(`${home}/snapshots/${id}`)).mode & 0o777
        assert.strictEqual(mode.toString(8), "700")
      }).pipe(Effect.provide(TestApp({ home }))),
    ),
  )

  it.live("tells what Claude did with each note, its words beside, and reopens one", () =>
    withRepo((repo, home) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: repo })
        yield* client.SendToSession({ id, text: "/conversation review-loop" })
        const all = yield* eventually(
          client.ReadSessionReview({ session: id, base: "all" }),
          (review) => review.diff.files.length === 3,
        )
        yield* eventually(
          Effect.flatMap(HeldSessions, (sessions) => sessions.get(id)),
          (session) => session.status === "idle",
        )
        // A note on the line the second turn rewrites, one on a test it leaves, one on the API:
        // numbered in the order of the list of files, the API first.
        yield* client.SaveReviewNote({
          session: id,
          note: linesNote(
            "turn-0001",
            "src/billing/invoice.ts",
            11,
            ["  const cents = Math.round(net * (1 + 0.2))"],
            "Keep VAT per country, not 0.2 inline.",
          ),
        })
        yield* client.SaveReviewNote({
          session: id,
          note: linesNote(
            "turn-0002",
            "src/billing/invoice.test.ts",
            4,
            ["test('rounds once, after VAT', () => {"],
            "Negative lines must not make a refund.",
          ),
        })
        yield* client.SaveReviewNote({
          session: id,
          note: fileNote("turn-0003", "src/api/invoices.ts", "Keep the public API."),
        })
        const sent = yield* client.SendReview({ session: id, base: "all", tree: all.tree })
        const numberOf = (note: string) =>
          sent.notes.find((one) => one.note.id === note)?.n ?? Number.NaN
        assert.deepStrictEqual(["turn-0003", "turn-0002", "turn-0001"].map(numberOf), [1, 2, 3])

        const answered = yield* reviewWhen(
          id,
          (review) => review.rounds[0]?.round.answeredAt !== null,
        )
        const [entry] = answered.rounds
        const claims = entry?.round.notes.map((one) => [one.n, one.claim?.said, one.claim?.words])
        assert.deepStrictEqual(claims, [
          [1, "notDone", "the API is public"],
          [2, "done", ""],
          [3, "done", ""],
        ])
        // #3: its line changed. #2: Claude says done, and its file did not move.
        assert.strictEqual(entry?.now["3"]?.place._tag, "Changed")
        assert.strictEqual(entry?.now["3"]?.fileChanged, true)
        assert.deepStrictEqual(entry?.now["2"], {
          place: { _tag: "Here", start: 4, end: 4, near: false },
          fileChanged: false,
        })
        assert.strictEqual(entry?.now["1"]?.fileChanged, false)

        // The desk tells it, from the review's file: one of three notes changed.
        const view = yield* first(client.WatchAttention(), (found) =>
          found.items.some((item) => item.source._tag === "Review"),
        )
        const line = view.items.find((item) => item.source._tag === "Review")
        assert.deepStrictEqual(line?.source, { _tag: "Review", session: id, round: 1 })
        assert.deepStrictEqual(
          line?.why,
          AttentionMessages.text("why.reviewAnswered", { changed: 1, open: 3 }),
        )

        // Resolved, a note keeps where its lines were; reopened, a new note follows it.
        yield* client.SettleReviewNote({ session: id, round: sent.id, n: 3, state: "resolved" })
        yield* client.SettleReviewNote({
          session: id,
          round: sent.id,
          n: 2,
          state: "reopened",
          reply: "There is still no test of a negative line.",
        })
        const settled = yield* reviewOf(id)
        const notes = settled.rounds[0]?.round.notes ?? []
        assert.strictEqual(notes[2]?.settled?.state, "resolved")
        assert.strictEqual(notes[2]?.settled?.placement._tag, "Changed")
        assert.strictEqual(notes[1]?.settled?.state, "reopened")
        assert.deepStrictEqual(Object.keys(settled.rounds[0]?.now ?? {}), ["1"])
        const [again] = settled.draft.notes
        assert.deepStrictEqual(again?.note.follows, { round: 1, n: 2 })
        assert.strictEqual(again?.note.body, "There is still no test of a negative line.")
        assert.deepStrictEqual(again?.place, { _tag: "Here", start: 4, end: 4, near: false })
        // Undone, the note is open again and the one that followed it leaves the draft.
        yield* client.SettleReviewNote({ session: id, round: sent.id, n: 2, state: "open" })
        const undone = yield* reviewOf(id)
        assert.isNull(undone.rounds[0]?.round.notes[1]?.settled)
        assert.deepStrictEqual(undone.draft.notes, [])
        const unknown = yield* Effect.flip(
          client.SettleReviewNote({ session: id, round: sent.id, n: 9, state: "resolved" }),
        )
        assert.strictEqual(keyOf(unknown), "core.reviews.noteUnknown")

        // Reopened with no words, it says its own; the next round says it follows.
        yield* client.SettleReviewNote({ session: id, round: sent.id, n: 2, state: "reopened" })
        const next = yield* client.SendReview({ session: id, base: "all", tree: null })
        assert.strictEqual(next.number, 2)
        const said = yield* first(
          client.WatchSession({ id }),
          ({ event }) => event._tag === "UserMessage" && event.text.includes(next.id),
        )
        assert.include(
          said.event._tag === "UserMessage" ? said.event.text : "",
          "Again (round 1, #2): Negative lines must not make a refund.",
        )
      }).pipe(Effect.provide(TestApp({ home }))),
    ),
  )
})
