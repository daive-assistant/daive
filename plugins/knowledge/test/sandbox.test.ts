import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import {
  Allow,
  Deny,
  isEnded,
  NO_CHOICES,
  newDraftId,
  type PermissionDecision,
  plan,
  type Session,
  subjectKey,
} from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Schedule, Stream } from "effect"
import { KEEPER_ACTION } from "../src/sandbox/conversations.ts"
import { issueId, ONTOLOGY } from "../src/sandbox/world.ts"
import { type Home, KnowledgePlugin, type ThingPage } from "../src/shared/index.ts"

/**
 * The base from one end to the other, in the sandbox of its example: a fake Neo4j, the agent « Keep
 * my knowledge » played by a scripted Claude Code, and the issues of a fake Linear.
 */
const PROJECT = fileURLToPath(new URL("../../../examples/knowledge", import.meta.url))

vi.setConfig({ testTimeout: 60_000 })

const inSandbox = <A, E>(
  body: (parts: Effect.Success<typeof setup>) => Effect.Effect<A, E>,
): Effect.Effect<A, unknown> =>
  Effect.flatMap(setup, body).pipe(
    Effect.scoped,
    Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })),
  )

const setup = Effect.gen(function* () {
  const core = yield* coreClient
  const sandbox = yield* sandboxClient
  const knowledge = yield* pluginClient(KnowledgePlugin)
  const home = (is: (one: Home) => boolean) => until(knowledge.WatchHome(), is)
  const page = (id: string, is: (one: ThingPage) => boolean) =>
    Effect.flatMap(
      until(knowledge.WatchThing({ id }), (one) => one !== null && is(one)),
      (one) => (one === null ? Effect.die("gone") : Effect.succeed(one)),
    )
  const happen = (cue: string) => sandbox.Happen({ cue: `knowledge/${cue}`, args: {} })
  const search = (words: string) =>
    knowledge.ListThings({ words, type: null, only: null, after: 0 })
  // The ontology the seed wrote is seen a moment after it.
  yield* home(({ state, ontology }) => state._tag === "Connected" && ontology.document !== null)
  /** Every thing has its embedding: a search goes by meaning. */
  yield* search("facture en double").pipe(
    Effect.repeat({
      schedule: Schedule.spaced("50 millis"),
      until: ({ things }) => things[0]?.id === "double-invoice",
    }),
    Effect.timeout("20 seconds"),
  )
  yield* until(core.WatchCatalog(), ({ launchables }) =>
    launchables.some(({ subject }) => subjectKey(subject) === KEEPER_ACTION),
  )

  /** How many turns ended in each session, as far as this test followed it. */
  const followed = new Map<string, number>()
  /** What the tools gave back in the turn that answers `text`, in the session `id`. */
  const sent = (id: string, text: string, before = followed.get(id) ?? 0) =>
    Effect.gen(function* () {
      yield* core.SendToSession({ id, text })
      let ended = 0
      const results: Array<string> = []
      yield* core.WatchSession({ id }).pipe(
        Stream.takeUntil(({ event }) => {
          if (event._tag === "TurnFinished") ended += 1
          else if (event._tag === "ToolResult" && ended === before) {
            results.push(JSON.stringify(event))
          }
          return ended > before
        }),
        Stream.runDrain,
        Effect.timeout("30 seconds"),
      )
      followed.set(id, before + 1)
      return results
    })
  const newSession = Effect.gen(function* () {
    const [workspace] = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
    return (yield* core.CreateSession({ workspace: workspace?.id ?? "" })).id
  })

  /** Launches the agent that writes the base, as its dialog does. */
  const keep = (how: { readonly shadow?: true }) =>
    Effect.gen(function* () {
      const snapshot = yield* until(core.WatchCatalog(), () => true)
      const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
      const launchable = snapshot.launchables.find(
        ({ subject }) => subjectKey(subject) === KEEPER_ACTION,
      )
      const refs = [{ kind: "workspace", id: workspaces[0]?.id ?? "" }]
      const found = yield* until(core.WatchTargets({ refs }), (all) =>
        all.every(({ _tag }) => _tag === "Found"),
      )
      if (launchable === undefined) return yield* Effect.die("no agent")
      const { request, needs } = plan({
        launchable,
        targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
        kinds: snapshot.targetKinds,
        workspaces,
        reads: {},
        choices: NO_CHOICES,
      })
      if (request === null) return yield* Effect.die(JSON.stringify(needs))
      return (yield* core.Launch({ request: { ...request, ...how } })).run.id
    })
  const ended = (id: string) => until(core.WatchRun({ id }), ({ status }) => isEnded(status))

  /** The next card that waits for me, once it is there: what it shows, answered. */
  const answered = new Set<string>()
  const answer = (decision: PermissionDecision) =>
    Effect.gen(function* () {
      const cards = (sessions: ReadonlyArray<Session>) =>
        sessions.flatMap(({ id, pending }) =>
          pending.filter((card) => !answered.has(card.id)).map((card) => ({ id, card })),
        )
      const all = yield* until(core.WatchSessions(), (sessions) => cards(sessions).length > 0)
      const [one] = cards(all)
      if (one === undefined) return yield* Effect.die("no card")
      answered.add(one.card.id)
      yield* core.AnswerPermission({ id: one.id, requestId: one.card.id, decision })
      return JSON.stringify(one.card)
    })

  return {
    core,
    sandbox,
    knowledge,
    home,
    page,
    happen,
    search,
    sent,
    newSession,
    keep,
    ended,
    answer,
  }
})

/** Written by me, never by the agent: what no write of Claude's changes. */
const MINE = "vat-per-line"

describe("the sandbox of the knowledge base", () => {
  it.live("shows a base that was lived in, and says when it is out of reach", () =>
    inSandbox(({ core, knowledge, home, happen, search }) =>
      Effect.gen(function* () {
        const first = yield* home(({ state, meaning }) => state._tag === "Connected" && meaning)
        assert.deepInclude(first.counts, { Service: 5, Decision: 7, Pitfall: 6, Issue: 7 })
        assert.deepStrictEqual(
          [first.contradictions, first.misfits, first.inbox.length, first.suggestions.length],
          [2, 1, 2, 1],
        )
        assert.deepStrictEqual(
          first.batches.map(({ id, added }) => [id, added]),
          [
            ["last-night", 3],
            ["by-hand", 2],
          ],
        )
        assert.isTrue(first.writesAlone)
        assert.isTrue((yield* core.CheckPluginSettings({ plugin: "knowledge" })).ok)

        // By meaning, in a language the base does not speak; and by words.
        const found = yield* search("facture en double")
        assert.isTrue(found.meaning)
        assert.strictEqual(found.things[0]?.id, "double-invoice")
        assert.strictEqual((yield* search("ENG-7")).things[0]?.id, issueId(7))
        assert.deepStrictEqual(
          (yield* knowledge.ListThings({
            words: "",
            type: null,
            only: "misfits",
            after: 0,
          })).things.map(({ id }) => id),
          ["roll-back"],
        )

        yield* happen("neo4j-down")
        const down = yield* home(({ state }) => state._tag !== "Connected")
        assert.strictEqual(down.state._tag, "Unreachable")
        assert.isNotNull(down.ontology.document)
        const refused = yield* Effect.flip(search("invoice"))
        assert.strictEqual(refused._tag, "Refused")
        yield* happen("neo4j-up")
        yield* home(({ state }) => state._tag === "Connected")
        assert.isNotEmpty((yield* search("invoice")).things)
      }),
    ),
  )

  it.live("writes what I say, relates it to an issue, and undoes it", () =>
    inSandbox(({ sandbox, knowledge, home, page }) =>
      Effect.gen(function* () {
        const id = yield* knowledge.SaveThing({
          id: null,
          thing: {
            type: "Pitfall",
            title: "Logs in JSON hide the stack of an error",
            text: "Print it on a line of its own.",
            fields: { cost: "An evening" },
          },
        })
        // ENG-18 is not in the base yet: it comes with the relation.
        yield* knowledge.SaveRelation({
          name: "FOUND_IN",
          from: { _tag: "Thing", id },
          to: { _tag: "Target", ref: { kind: "linear.issue", id: "issue-eng-18" } },
        })
        const written = yield* page(id, ({ around }) => around.relations.length === 1)
        assert.deepInclude(written.thing, {
          type: "Pitfall",
          text: "Print it on a line of its own.",
        })
        assert.deepInclude(written.thing.proof, { by: "me", trust: "own" })
        const issue = written.around.things.find((one) => one.id === issueId(18))
        assert.deepInclude(issue, { label: "ENG-18", title: "Write the logs as JSON" })

        const refused = yield* Effect.flip(
          knowledge.SaveRelation({
            name: "DEPENDS_ON",
            from: { _tag: "Thing", id },
            to: { _tag: "Thing", id: "billing" },
          }),
        )
        assert.strictEqual(refused._tag, "Refused")

        const { batches } = yield* home((one) => one.batches.length === 4)
        const undo = (at: number) =>
          knowledge.UndoBatch({ _tag: "Batch", id: batches[at]?.id ?? "" })
        // The relation and the copy it brought, then the thing.
        assert.deepStrictEqual(yield* undo(0), { restored: 2, kept: [] })
        yield* page(id, ({ around }) => around.relations.length === 0)
        assert.deepStrictEqual(yield* undo(1), { restored: 1, kept: [] })
        yield* until(knowledge.WatchThing({ id }), (one) => one === null)
        // What the night wrote, before this sandbox was even started.
        const night = yield* knowledge.UndoBatch({ _tag: "Batch", id: "last-night" })
        assert.deepStrictEqual(night, { restored: 3, kept: [] })
        yield* until(knowledge.WatchThing({ id: "stale-totals" }), (one) => one === null)

        const writes = yield* sandbox.ListFakeWrites({ plugin: "knowledge" })
        assert.isTrue(writes.every(({ kind }) => kind === "write"))
      }),
    ),
  )

  it.live("answers a session, marks what came from outside, and only ever reads for it", () =>
    inSandbox(({ core, sent, newSession }) =>
      Effect.gen(function* () {
        const id = yield* newSession
        const [ontology, found, around, rows] = yield* sent(id, "/conversation asks-the-base")
        assert.include(ontology, "FOUND_IN")
        assert.include(found, "Retries double the invoice")
        assert.include(around, "we had already made the invoice")
        assert.include(rows, "Exports")

        const other = yield* newSession
        const isOutside = Effect.map(
          until(core.WatchSessions(), (all) => all.some((one) => one.id === other)),
          (all) => all.find((one) => one.id === other)?.readOutside === true,
        )
        const call = (tool: string, input: object) =>
          Effect.map(sent(other, `call knowledge_${tool} ${JSON.stringify(input)}`), (all) =>
            all.join("\n"),
          )
        assert.include(yield* call("around", { thing: "utc" }), "UTC")
        assert.isFalse(yield* isOutside)
        assert.include(yield* call("around", { thing: "login-loop" }), "Safari")
        assert.isTrue(yield* isOutside)

        const write = yield* call("query", { cypher: "MATCH (n) DETACH DELETE n" })
        assert.include(write, "Only queries that read are run")
        const file = yield* call("query", {
          cypher: "LOAD CSV FROM 'file:///etc/passwd' AS row RETURN row",
        })
        assert.include(file, "refused for its LoadCSV")
        assert.include(yield* call("around", { thing: MINE }), "VAT is rounded on each line")
      }),
    ),
  )

  it.live("has the agent write what a session taught, without a card, and leaves mine alone", () =>
    inSandbox(({ core, knowledge, happen, home, page, search, sent }) =>
      Effect.gen(function* () {
        yield* happen("session-teaches")
        const { batches, inbox } = yield* home((one) => one.batches.length === 4)
        assert.deepStrictEqual(inbox, [])
        assert.deepInclude(batches[1], { by: "claude", added: 3, changed: 0 })
        assert.include(batches[1]?.source, "Check the signature of the webhooks")
        const [taught] = (yield* search("signature of a parsed body")).things
        assert.strictEqual(taught?.title, "A parsed body never matches its signature")
        const { around } = yield* page(taught?.id ?? "", () => true)
        assert.sameMembers(
          around.things.map(({ id }) => id),
          [taught?.id ?? "", "webhooks", issueId(12)],
        )

        // The agent's session goes on, with the same tools.
        const sessions = yield* until(core.WatchSessions(), () => true)
        const writer = sessions.find(({ run }) => run !== null)?.id ?? ""
        yield* sent(writer, "/conversation echo", 1)
        const write = (input: object) =>
          Effect.map(sent(writer, `call knowledge_write ${JSON.stringify(input)}`), (all) =>
            all.join("\n"),
          )
        const quote = "Said so."
        const decision = { type: "Decision", fields: { status: "replaced" }, quote }
        assert.include(
          yield* write({ things: [{ ...decision, id: MINE, title: "Nothing is rounded" }] }),
          "it stays as it is",
        )
        assert.include(yield* write({ remove: [MINE] }), "it stays as it is")
        assert.include(
          yield* write({
            things: [{ type: "Pitfall", title: "The invoice is doubled on a retry", quote }],
          }),
          "double-invoice",
        )
        assert.strictEqual(
          (yield* page(MINE, () => true)).thing.title,
          "VAT is rounded on each line, then added up",
        )
        assert.lengthOf((yield* home(() => true)).batches, 4)
        const after = yield* until(core.WatchSessions(), () => true)
        assert.isTrue(after.every(({ pending }) => pending.length === 0))

        // Everything that was learned from that session goes at once.
        const undone = yield* knowledge.UndoBatch({
          _tag: "Session",
          session: batches[1]?.session ?? "",
        })
        assert.deepStrictEqual(undone, { restored: 3, kept: [] })
      }),
    ),
  )

  it.live("asks before each write of the agent once I no longer trust the address", () =>
    inSandbox(({ core, knowledge, home, keep, ended, answer }) =>
      Effect.gen(function* () {
        yield* core.SetPluginSettings({ plugin: "knowledge", values: { writesAlone: [] } })
        yield* home(({ writesAlone }) => !writesAlone)
        const run = yield* keep({})
        const card = yield* answer(new Allow({}))
        assert.include(card, "A parsed body never matches its signature")
        assert.include(yield* answer(new Deny({ reason: "Not that one" })), "books")
        yield* ended(run)
        const { batches } = yield* home((one) => one.batches.length === 3)
        assert.deepInclude(batches[0], {
          added: 3,
          titles: ["A parsed body never matches its signature"],
        })
        yield* knowledge.UndoBatch({ _tag: "Batch", id: batches[0]?.id ?? "" })
      }),
    ),
  )

  it.live("holds every write of a dry run, even where Claude writes alone", () =>
    inSandbox(({ core, sandbox, home, keep, ended }) =>
      Effect.gen(function* () {
        const run = yield* keep({ shadow: true })
        assert.strictEqual((yield* ended(run)).status, "succeeded")
        const held = yield* until(core.WatchWouldDos({ run }), ({ items }) => items.length === 2)
        assert.include(JSON.stringify(held.items[0]), "A parsed body never matches its signature")
        const { batches, inbox } = yield* home(() => true)
        assert.lengthOf(batches, 2)
        assert.lengthOf(inbox, 2)
        // Only the copies of the issues were written, by Daive itself.
        const writes = yield* sandbox.ListFakeWrites({ plugin: "knowledge" })
        assert.notInclude(JSON.stringify(writes), "A parsed body")
      }),
    ),
  )

  it.live("has Claude write the ontology beside me, which I save", () =>
    inSandbox(({ knowledge, home, sent }) =>
      Effect.gen(function* () {
        const { ontology } = yield* home(({ state }) => state._tag === "Connected")
        const id = newDraftId(Date.now(), 0.5)
        yield* knowledge.CreateDraft({ id, document: ONTOLOGY })
        const { session } = yield* knowledge.OpenAuthor({ draft: id })
        const [kinds, , checked] = yield* sent(session, "Add the customers.")
        assert.include(kinds, "linear.issue")
        // The one thing of the base that does not fit was there before: nothing new.
        assert.include(checked, '\\"problems\\":[]')
        assert.lengthOf(checked?.match(/\\"why\\"/g) ?? [], 1)
        const draft = yield* until(
          knowledge.WatchDraft({ id }),
          (one) =>
            one._tag === "Draft" &&
            one.state.document?.types.some(({ name }) => name === "Customer") === true,
        )
        const document = draft._tag === "Draft" ? draft.state.document : null
        if (document === null) return yield* Effect.die("no document")
        const saved = yield* knowledge.SaveOntology({
          document,
          base: ontology.digest,
          renames: [],
          draft: id,
        })
        assert.deepStrictEqual(saved.issues, [])
        const bad = yield* Effect.flip(
          knowledge.SaveOntology({ document, base: ontology.digest, renames: [], draft: null }),
        )
        assert.strictEqual(
          bad._tag === "Refused" ? textKeyOf(bad.message) : bad._tag,
          "knowledge.ontology.changed",
        )
      }),
    ),
  )
})
