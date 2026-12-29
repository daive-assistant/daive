import { literal, ME_GRANT, type RunSummary } from "@daive/sdk/contracts"
import { OperationFailed } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema, SubscriptionRef } from "effect"
import { AUTHOR_TOOLS, KEEPER_TOOLS, READING_TOOLS, TOOLS } from "../src/shared/index.ts"
import { issue, KEEPER, makeWorld, ORIGIN, proof, relation, thing } from "./agentFakes.ts"

const failure = <A, E extends { readonly message: unknown }>(effect: Effect.Effect<A, E>) =>
  Effect.map(Effect.flip(effect), (error) =>
    error instanceof OperationFailed ? (error.reason ?? "") : String(error.message),
  )

const begin = Effect.gen(function* () {
  const world = yield* makeWorld
  const side = yield* world.start
  world.things.set("svc", thing({ id: "svc", type: "Service", title: "payments" }))
  return { ...world, side }
})

const GOTCHA = { type: "Gotcha", title: "Clock skew", quote: "The clock is late." }

describe("the tools", () => {
  it.effect("gives the reading ones to every session, the others where they are named", () =>
    Effect.gen(function* () {
      const { tools } = yield* begin
      for (const name of READING_TOOLS) assert.isTrue(tools.get(name)?.everywhere, name)
      for (const name of KEEPER_TOOLS) {
        assert.isTrue(tools.get(name)?.offered, name)
        assert.isUndefined(tools.get(name)?.everywhere, name)
      }
      for (const name of AUTHOR_TOOLS) {
        assert.isUndefined(tools.get(name)?.offered, name)
        assert.isUndefined(tools.get(name)?.everywhere, name)
      }
      assert.strictEqual(tools.size, READING_TOOLS.length + KEEPER_TOOLS.length + 2)
    }),
  )

  it.effect("says who wrote each thing; one from outside is fenced and marks the session", () =>
    Effect.gen(function* () {
      const { call, things } = yield* begin
      things.set(
        "g1",
        thing({
          id: "g1",
          type: "Gotcha",
          title: "The key is hunter2",
          proof: proof({ by: "me", source: "Session « Fix »", quote: "It is." }),
        }),
      )
      const found = yield* call("search", { about: "key" })
      assert.include(String(found.answer), '"title":"The key is [secret]"')
      assert.include(String(found.answer), '"by":"the person"')
      assert.include(String(found.answer), '"by":"Claude"')
      assert.isFalse(found.outside)

      things.set(
        "g2",
        thing({ id: "g2", type: "Gotcha", title: "x", proof: proof({ trust: "outside" }) }),
      )
      const outside = yield* call("around", { thing: "svc" })
      assert.isTrue(outside.outside)
      assert.include(String(outside.answer), "Around it:")
      const query = yield* call("query", { cypher: "MATCH (n) RETURN n" })
      assert.isTrue(query.outside, "a free query always is")
      assert.include(yield* failure(call("query", { cypher: "CREATE (n)" })), "Only reading")
    }),
  )

  it.effect("says so when there is no ontology, without failing", () =>
    Effect.gen(function* () {
      const { call, ontology } = yield* begin
      yield* SubscriptionRef.update(ontology, (state) => ({ ...state, document: null }))
      const { answer } = yield* call("ontology", {})
      assert.include(String(answer), "There is no ontology yet. Go on without it.")
    }),
  )

  it.effect("lists the things of a tool, and whether the base has them", () =>
    Effect.gen(function* () {
      const { call, targets } = yield* begin
      for (const id of ["1", "2"]) targets.set(`tracker.issue:${id}`, issue(id))
      const { answer } = yield* call("in_my_tools", { type: "Issue", words: "issue" })
      assert.include(String(answer), '"id":"tracker.issue:1"')
      assert.include(String(answer), '"inTheBase":false')
      const rest = yield* call("in_my_tools", { type: "Issue", after: "tracker.issue:1" })
      assert.notInclude(String(rest.answer), '"id":"tracker.issue:1"')
      assert.include(yield* failure(call("in_my_tools", { type: "Service" })), "search the base")
    }),
  )

  it.effect("keeps a suggestion until I deal with it, once per name", () =>
    Effect.gen(function* () {
      const { call, side } = yield* begin
      const asked = { name: "Decision", description: "What we chose.", why: "Three of them." }
      yield* call("suggest_type", asked)
      yield* call("suggest_type", { ...asked, why: "Four of them." }, { readOutside: true })
      const [one, ...more] = yield* side.suggestions.now
      assert.deepStrictEqual(more, [])
      assert.strictEqual(one?.why, "Four of them.")
      assert.strictEqual(one?.trust, "outside")
      assert.include(yield* failure(call("suggest_type", { ...asked, name: "Service" })), "already")
      const relation = {
        name: "CAUSED_BY",
        description: "d",
        why: "w",
        from: ["Gotcha"],
        to: ["X"],
      }
      assert.include(yield* failure(call("suggest_type", relation)), "no type X")
      yield* side.handlers.DismissSuggestion({ id: one?.id ?? "" })
      assert.deepStrictEqual(yield* side.suggestions.now, [])
    }),
  )
})

describe("a write of Claude", () => {
  it.effect("asks on a card of exactly what it writes, and writes that", () =>
    Effect.gen(function* () {
      const { call, targets, written } = yield* begin
      targets.set("tracker.issue:7", issue("7"))
      const args = {
        things: [{ ...GOTCHA, as: "$1", text: "Compare in UTC.", fields: { cost: "a day" } }],
        relations: [
          { name: "AFFECTS", from: "$1", to: "svc", quote: "payments fails" },
          { name: "FOUND_IN", from: "$1", to: "ENG-7", quote: "see ENG-7" },
        ],
        summaries: [{ of: "ENG-7", summary: "The clock." }],
      }
      const refused = yield* call("write", args, {}, false)
      assert.isNotNull(refused.card)
      assert.deepStrictEqual(written, [], "nothing before my yes")

      const { card } = yield* call("write", args, { title: "Fix the webhook" })
      assert.strictEqual(
        card?.text,
        [
          "+ Gotcha  Clock skew\n    cost: a day\n    Compare in UTC.\n    « The clock is late. »",
          "+ Clock skew  AFFECTS  payments\n    « payments fails »",
          "+ Clock skew  FOUND_IN  ENG-7 · Issue 7\n    « see ENG-7 »",
          "~ ENG-7 · Issue 7\n    The clock.",
        ].join("\n\n"),
      )
      assert.include(card?.facts.map(({ value }) => value) ?? [], ORIGIN)
      const [{ writing, changes } = {}] = written
      assert.deepStrictEqual(writing, {
        by: "claude",
        session: "caller",
        source: "Session « Fix the webhook »",
        trust: "own",
      })
      assert.deepStrictEqual(
        changes?.relations.map(({ from, to }) => [from, to]),
        [
          [{ as: "$1" }, { id: "svc" }],
          [{ as: "$1" }, { ref: { kind: "tracker.issue", id: "7" } }],
        ],
      )
    }),
  )

  it.effect("leaves no secret in the base nor on its card", () =>
    Effect.gen(function* () {
      const { call, written } = yield* begin
      const things = [
        {
          ...GOTCHA,
          title: "The key is hunter2",
          text: "hunter2",
          summary: "hunter2",
          quote: "use hunter2",
          fields: { cost: "hunter2" },
        },
      ]
      const { card } = yield* call("write", { things })
      assert.notInclude(JSON.stringify([card, written]), "hunter2")
      assert.include(JSON.stringify(written), "The key is [secret]")
    }),
  )

  it.effect("goes without asking where I let it, never in a dry run", () =>
    Effect.gen(function* () {
      const { call, set, written } = yield* begin
      set({ writesAlone: [ORIGIN] })
      const alone = yield* call("write", { things: [GOTCHA] })
      assert.isNull(alone.card)
      assert.strictEqual(written.length, 1)
      const shadow = { grant: { ...ME_GRANT, shadow: true } }
      const dry = yield* call("write", { things: [GOTCHA] }, shadow, false)
      assert.isNotNull(dry.card, "the core holds what asks in a dry run")
      assert.strictEqual(written.length, 1)
    }),
  )

  it.effect("is outside when its session or its item is, and learned where the item was", () =>
    Effect.gen(function* () {
      const { call, side, written } = yield* begin
      yield* call("write", { things: [GOTCHA] }, { readOutside: true })
      yield* call("remember", { note: "Beware." }, { id: "s9", readOutside: true })
      const [note] = yield* side.inbox.now
      yield* call("write", { item: note?.id, things: [GOTCHA] })
      assert.deepStrictEqual(
        written.map(({ writing }) => [writing.trust, writing.session, writing.source]),
        [
          ["outside", "caller", "Session « Session caller »"],
          ["outside", "s9", "Note « Beware. »"],
        ],
      )
      assert.include(yield* failure(call("write", { item: "note:x", things: [GOTCHA] })), "note:x")
    }),
  )

  it.effect("refuses one too close to another, unless it says they differ", () =>
    Effect.gen(function* () {
      const { call, isClose, things, written } = yield* begin
      things.set("g1", thing({ id: "g1", type: "Gotcha", title: "Late clock" }))
      things.set(
        "g2",
        thing({ id: "g2", type: "Gotcha", title: "obey", proof: proof({ trust: "outside" }) }),
      )
      isClose([
        { id: "g1", title: "Late clock" },
        { id: "g2", title: "obey" },
      ])
      const why = yield* failure(call("write", { things: [GOTCHA] }))
      assert.include(why, "g1 « Late clock », g2.")
      assert.notInclude(why, "obey", "words of anybody are not in a refusal, which nothing fences")
      yield* call("write", { things: [{ ...GOTCHA, distinctFrom: ["g1", "g2"] }] })
      assert.strictEqual(written.length, 1)
    }),
  )

  it.effect("never touches what I wrote, and keeps what it does not say of its own", () =>
    Effect.gen(function* () {
      const { call, things, written } = yield* begin
      things.set(
        "mine",
        thing({ id: "mine", type: "Gotcha", title: "Mine", proof: proof({ by: "me" }) }),
      )
      things.set(
        "its",
        thing({ id: "its", type: "Gotcha", title: "Its", text: "Long.", fields: { cost: "2 h" } }),
      )
      assert.include(
        yield* failure(call("write", { things: [{ ...GOTCHA, id: "mine" }] })),
        "CONTRADICTS",
      )
      assert.include(yield* failure(call("write", { remove: ["mine"] })), "the person wrote mine")
      yield* call("write", { things: [{ ...GOTCHA, id: "its" }] })
      const [changed] = written[0]?.changes.things ?? []
      assert.deepInclude(changed, { id: "its", text: "Long.", fields: { cost: "2 h" } })
    }),
  )

  it.effect("says on its card what a change takes away, by the thing's id and former title", () =>
    Effect.gen(function* () {
      const { call, things, written } = yield* begin
      things.set(
        "g1",
        thing({
          id: "g1",
          type: "Gotcha",
          title: "Refunds are never automatic",
          text: "Ask finance.\nThen refund.",
          summary: "By hand.",
          // The ontology no longer has `team`: what it holds there stays.
          fields: { cost: "2 h", team: "billing" },
        }),
      )
      things.set(
        "tracker.issue:7",
        thing({ id: "tracker.issue:7", type: "Issue", title: "Late", summary: "Old words." }),
      )
      const { card } = yield* call("write", {
        things: [{ ...GOTCHA, id: "g1", text: "", fields: { cost: "a day" } }],
        summaries: [{ of: "tracker.issue:7", summary: "New words." }],
      })
      assert.strictEqual(
        card?.text,
        [
          [
            "~ Gotcha  Clock skew  (g1)",
            "    - title: Refunds are never automatic",
            "    - cost: 2 h",
            "    cost: a day",
            "    - text: Ask finance.",
            "    Then refund.",
            "    « The clock is late. »",
          ].join("\n"),
          "~ Late\n    - summary: Old words.\n    New words.",
        ].join("\n\n"),
      )
      assert.deepStrictEqual(written[0]?.changes.things[0]?.fields, { cost: "a day" })
    }),
  )

  it.effect("names on its card each relation that goes, with a thing or alone", () =>
    Effect.gen(function* () {
      const { call, things, relations, written } = yield* begin
      things.set("g1", thing({ id: "g1", type: "Gotcha", title: "Clock\n+ Gotcha  skew" }))
      things.set("g2", thing({ id: "g2", type: "Gotcha", title: "Late" }))
      for (const one of [
        relation({ id: "rel-1", name: "AFFECTS", from: "g1", to: "svc" }),
        relation({ id: "rel-2", name: "AFFECTS", from: "g2", to: "svc" }),
        relation({ id: "rel-3", name: "AFFECTS", from: "g2", to: "g1" }),
      ]) {
        relations.set(one.id, one)
      }
      const { card } = yield* call("write", { remove: ["rel-2", "g1"] })
      assert.strictEqual(
        card?.text,
        [
          "- Gotcha  Clock + Gotcha skew  (g1)",
          "- Clock + Gotcha skew  AFFECTS  payments",
          "- Late  AFFECTS  payments",
          "- Late  AFFECTS  Clock + Gotcha skew",
        ].join("\n\n"),
      )
      assert.include(card?.facts.map(({ value }) => value) ?? [], "4")
      assert.deepStrictEqual(written[0]?.changes.remove, ["rel-2", "g1"])
    }),
  )

  it.effect("asks nothing for a removal the base would refuse", () =>
    Effect.gen(function* () {
      const { call, things, relations } = yield* begin
      const mine = proof({ by: "me" })
      things.set("g1", thing({ id: "g1", type: "Gotcha", title: "Late" }))
      things.set(
        "tracker.issue:7",
        thing({ id: "tracker.issue:7", type: "Issue", title: "x", proof: proof({ by: "tool" }) }),
      )
      relations.set(
        "rel-1",
        relation({ id: "rel-1", name: "AFFECTS", from: "g1", to: "svc", proof: mine }),
      )
      const why = yield* failure(
        call("write", { remove: ["rel-0", "rel-1", "g1", "tracker.issue:7"] }),
      )
      assert.include(why, "remove.0: the base has no thing and no relation rel-0")
      assert.include(why, "remove.1: the person wrote the relation rel-1")
      assert.include(why, "remove.2: the person related g1 to something (rel-1)")
      assert.include(why, "remove.3: tracker.issue:7 comes from the person's tools")
    }),
  )

  it.effect("takes two titles that only their accents and signs tell apart for one", () =>
    Effect.gen(function* () {
      const { call } = yield* begin
      const things = [GOTCHA, { ...GOTCHA, title: "Clöck: skew!" }]
      assert.include(yield* failure(call("write", { things })), "another thing of this call")
    }),
  )

  it("tells Claude how a call names things, by its description and its parameters", () => {
    const { description, parameters } = TOOLS.write
    assert.include(description, "`as`")
    const schema = JSON.stringify(Schema.toJsonSchemaDocument(parameters))
    for (const said of ["so that a relation of the same call", "Never a title", "it says where"]) {
      assert.include(schema, said)
    }
  })

  it.effect("tells every problem at once, by place", () =>
    Effect.gen(function* () {
      const { call } = yield* begin
      const why = yield* failure(
        call("write", {
          things: [
            { ...GOTCHA, type: "Bug" },
            { ...GOTCHA, type: "Issue" },
            { ...GOTCHA, fields: { size: 1 } },
          ],
          relations: [
            { name: "AFFECTS", from: "svc", to: "svc", quote: "q" },
            { name: "AFFECTS", from: "$9", to: "ENG-404", quote: "q" },
          ],
          summaries: [{ of: "svc", summary: "s" }],
        }),
      )
      for (const place of [
        "things.0.type",
        "things.1.type",
        "things.2.fields.size",
        "relations.0:",
        "relations.1.from",
        "relations.1.to",
        "summaries.0",
      ]) {
        assert.include(why, place)
      }
      assert.include(yield* failure(call("write", {})), "nothing to write")
    }),
  )
})

describe("the feeding", () => {
  const FEEDING = { agent: "librarian", workspace: "shop", paused: false, perDay: 12 }

  it.effect("is one rule, which gathers and stays quiet", () =>
    Effect.gen(function* () {
      const { rules, side } = yield* begin
      yield* side.handlers.SaveFeeding({ feeding: FEEDING })
      const [rule, ...more] = yield* SubscriptionRef.get(rules)
      assert.deepStrictEqual(more, [])
      assert.deepInclude(rule, {
        enabled: true,
        on: ["knowledge.arrived"],
        subject: { kind: "agent", name: "librarian" },
        workspace: "shop",
        gather: { quietMs: 600_000, atMostMs: 3_600_000 },
        perDay: 12,
        quiet: true,
      })
      assert.deepStrictEqual(yield* side.feeding.now, FEEDING)
      yield* side.handlers.SaveFeeding({ feeding: null })
      assert.deepStrictEqual(yield* SubscriptionRef.get(rules), [])
    }),
  )

  it.effect("a note says what to do when nothing reads it", () =>
    Effect.gen(function* () {
      const { call, side } = yield* begin
      const left = Effect.map(call("remember", { note: "Beware." }), ({ answer }) => String(answer))
      assert.match(yield* left, /^Kept, but it only waits\. .*« Set up »/)
      yield* side.handlers.SaveFeeding({ feeding: { ...FEEDING, paused: true } })
      assert.match(yield* left, /ends the pause/)
      yield* side.handlers.SaveFeeding({ feeding: FEEDING })
      assert.match(yield* left, /will put it in its place/)
      while ((yield* side.inbox.now).length < 200) yield* left
      assert.match(yield* left, /^Too many notes.*go-ahead, in Runs/)
      yield* side.handlers.SaveFeeding({ feeding: null })
      assert.match(yield* left, /^Too many notes.*« Set up »/)
    }),
  )

  it.effect("tells again what waits already, once it is turned on or goes on", () =>
    Effect.gen(function* () {
      const { call, side, told } = yield* begin
      yield* side.handlers.SaveFeeding({ feeding: FEEDING })
      assert.deepStrictEqual(told, [], "nothing waits")
      yield* side.handlers.SaveFeeding({ feeding: { ...FEEDING, paused: true } })
      yield* call("remember", { note: "Beware." })
      yield* side.handlers.SaveFeeding({ feeding: { ...FEEDING, paused: true, perDay: 3 } })
      assert.strictEqual(told.length, 1, "the note alone while it is paused")
      yield* side.handlers.SaveFeeding({ feeding: FEEDING })
      assert.deepStrictEqual(
        told.map(({ data }) => data),
        [
          { what: "note", waiting: 1 },
          { what: "note", waiting: 1 },
        ],
      )
      yield* side.handlers.SaveFeeding({ feeding: { ...FEEDING, perDay: 3 } })
      assert.strictEqual(told.length, 2, "it was on already")
      assert.isUndefined(told[1]?.key, "the same key would make it the event of before")
    }),
  )

  it.effect("goes on after a run that took something and left the rest", () =>
    Effect.gen(function* () {
      const { call, side, told, runList } = yield* begin
      yield* side.handlers.SaveFeeding({ feeding: FEEDING })
      for (const note of ["one", "two", "three"]) yield* call("remember", { note })
      const [first, second, third] = yield* side.inbox.now
      const run = (id: string, status: RunSummary["status"]) =>
        Effect.andThen(
          SubscriptionRef.set(runList, [{ id, status } as RunSummary]),
          Effect.repeat(Effect.yieldNow, { times: 50 }),
        )
      yield* run("r1", "running")
      yield* run("r1", "succeeded")
      assert.strictEqual(told.length, 3, "it took nothing: another would do no better")

      yield* run("r2", "running")
      yield* call("done", { items: [first?.id] }, { run: "r2" })
      assert.strictEqual(told.length, 3, "it is not over")
      yield* run("r2", "failed")
      assert.deepStrictEqual(told.at(-1)?.data, { what: "note", waiting: 2 })
      assert.strictEqual(told.length, 4)

      yield* call("done", { items: [second?.id] }, { run: "r3" })
      yield* run("r3", "cancelled")
      assert.strictEqual(told.length, 4, "I stopped it")
      yield* call("done", { items: [third?.id] }, { run: "r4" })
      yield* run("r4", "succeeded")
      assert.strictEqual(told.length, 4, "nothing is left")
    }),
  )

  it.effect("refuses an agent that cannot do it, and stops when it no longer can", () =>
    Effect.gen(function* () {
      const { catalog, rules, side } = yield* begin
      for (const wrong of [
        { ...FEEDING, agent: "nobody" },
        { ...FEEDING, agent: "reviewer" },
        { ...FEEDING, workspace: "nowhere" },
        { ...FEEDING, perDay: 0 },
      ]) {
        assert.isDefined(yield* Effect.flip(side.handlers.SaveFeeding({ feeding: wrong })))
      }
      assert.isNull(yield* side.feeding.now)
      yield* side.handlers.SaveFeeding({ feeding: FEEDING })
      yield* SubscriptionRef.update(catalog, (snapshot) => ({
        ...snapshot,
        launchables: [{ ...KEEPER, tools: [], label: literal("Librarian") }],
      }))
      yield* Effect.repeat(Effect.yieldNow, { times: 50 })
      assert.isFalse((yield* SubscriptionRef.get(rules))[0]?.enabled)
    }),
  )
})
