import { assert, describe, it } from "@effect/vitest"
import { Effect, type Scope } from "effect"
import type { Neo4j } from "../../src/server/adapters/neo4j.ts"
import type { Props } from "../../src/server/domain/statements.ts"
import type { Base } from "../../src/server/ports.ts"
import {
  type Connected,
  changes,
  claude,
  graphWorld,
  issue,
  ME,
  newThing,
  ontologyOf,
} from "./graphWorld.ts"

/** Where the graph is tried: in memory at each run, on a real Neo4j when one is given. */
export interface Place {
  readonly neo4j: Effect.Effect<Neo4j>
  readonly connected?: Connected
  /** Sets properties of a thing, by its key, without Daive. */
  readonly hand: (key: string, props: Props) => Effect.Effect<void>
  /** Two texts one says as the other, and one that says something else. */
  readonly said: { readonly once: string; readonly again: string; readonly other: string }
}

/** `effect` again until `is` holds of what it gives: what a quiet fiber does takes a moment. */
export const eventually = <A, E>(
  effect: Effect.Effect<A, E>,
  is: (value: A) => boolean,
): Effect.Effect<A, E> =>
  Effect.gen(function* () {
    for (let i = 0; i < 100; i++) {
      const value = yield* effect
      if (is(value)) return value
      yield* Effect.sleep("50 millis")
    }
    return yield* effect
  })

const titles = (found: { readonly things: ReadonlyArray<{ readonly title: string }> }) =>
  found.things.map(({ title }) => title)

let bases = 0

/** The rules of the graph, the same wherever it is. `placeOf` makes one for the base `key`. */
export const graphScenarios = (
  name: string,
  placeOf: (key: string) => Effect.Effect<Place, never, Scope.Scope>,
) => {
  const start = Effect.gen(function* () {
    bases++
    const key = `test-${Date.now().toString(36)}-${bases}`
    const place = yield* placeOf(key)
    const world = yield* graphWorld(key, place.neo4j, place.connected)
    return { ...world, place, key }
  })
  const refusedBy = <A>(write: Effect.Effect<A, { readonly reason: string }>) =>
    Effect.map(Effect.flip(write), ({ reason }) => reason)
  /** A pitfall of Claude's that affects a service, found in an issue of the tracker. */
  const learned = (base: Base) =>
    base.write(
      claude("s1"),
      changes({
        things: [
          newThing("Service", "Payment"),
          newThing("Pitfall", "Retries charge twice", {
            as: "$1",
            text: "The gateway keeps no key.",
            fields: { cost: "high" },
            quote: "it charged me twice",
          }),
        ],
        relations: [{ name: "FOUND_IN", from: { as: "$1" }, to: { ref: REF }, quote: null }],
      }),
    )
  const REF = { kind: "tracker.issue", id: "7" }

  describe(name, () => {
    it.live("writes things, their relations and the copies of my tools' at once", () =>
      Effect.gen(function* () {
        const { base, publish } = yield* start
        publish(issue("7"))
        const { batch, ids, relations } = yield* learned(base)
        assert.deepStrictEqual([batch.added, batch.changed, batch.removed], [4, 0, 0])
        assert.deepStrictEqual(batch.titles, ["Payment", "Retries charge twice"])
        const [service = "", pitfall = ""] = ids
        assert.match(service, /^service-/)
        assert.strictEqual(relations[0]?.to, "tracker.issue:7")

        const page = yield* base.page(pitfall)
        assert.strictEqual(page?.thing.text, "The gateway keeps no key.")
        assert.deepStrictEqual(page?.thing.fields, { cost: "high" })
        assert.deepStrictEqual(page?.thing.proof, {
          by: "claude",
          at: batch.at,
          batch: batch.id,
          session: "s1",
          source: "session:1",
          quote: "it charged me twice",
          trust: "own",
        })
        assert.sameMembers(titles(page?.around ?? { things: [] }), [
          "Retries charge twice",
          "Issue 7",
        ])
        const copy = yield* base.thing("tracker.issue:7")
        assert.deepStrictEqual(copy?.target, {
          kind: "tracker.issue",
          id: "7",
          url: "https://tracker.example/7",
          state: "Open",
          tags: ["pay"],
        })
        assert.strictEqual(copy?.proof.trust, "team")
        assert.deepStrictEqual(yield* base.counts, {
          types: { Service: 1, Pitfall: 1, Issue: 1 },
          relations: { FOUND_IN: 1 },
        })
        for (const end of ["tracker.issue:7", "eng-7", "https://tracker.example/7"]) {
          assert.strictEqual(yield* base.find(end), "tracker.issue:7")
        }
        assert.strictEqual(yield* base.find("https://tracker.example/7/diffs"), "tracker.issue:7")
        assert.isNull(yield* base.find("nothing"))
        assert.deepStrictEqual(
          yield* base.known([REF, { ...REF, id: "8" }]),
          new Set(["tracker.issue:7"]),
        )
        const home = yield* base.home
        assert.strictEqual(home.state._tag, "Connected")
        assert.deepStrictEqual(home.counts, { Service: 1, Pitfall: 1, Issue: 1 })
        assert.deepStrictEqual(home.batches, [batch])
        assert.strictEqual(home.latest.length, 2)
      }),
    )

    it.live("writes all of it or nothing, and says why by place", () =>
      Effect.gen(function* () {
        const { base } = yield* start
        const reason = yield* refusedBy(
          base.write(
            claude("s1"),
            changes({
              things: [newThing("Service", "Payment"), newThing("Nothing", "Of no type")],
              relations: [
                { name: "FOUND_IN", from: { id: "nobody" }, to: { ref: REF }, quote: null },
              ],
            }),
          ),
        )
        assert.include(reason, "things.1")
        assert.include(reason, "relations.0")
        assert.deepStrictEqual((yield* base.counts).types, {})
      }),
    )

    it.live("lets Claude change and remove nothing of mine, and makes mine what I save", () =>
      Effect.gen(function* () {
        const { base } = yield* start
        const mine = yield* base.write(ME, changes({ things: [newThing("Service", "Payment")] }))
        const [id = ""] = mine.ids
        const said = { ...newThing("Service", "Paiement"), id }
        yield* refusedBy(base.write(claude("s1"), changes({ things: [said] })))
        yield* refusedBy(base.write(claude("s1"), changes({ remove: [id] })))
        assert.strictEqual((yield* base.thing(id))?.title, "Payment")

        // One of Claude's, but a relation of mine stands on it: it goes with nobody but me.
        const its = yield* base.write(
          claude("s1", { trust: "outside" }),
          changes({ things: [newThing("Pitfall", "Slow at night")] }),
        )
        const [other = ""] = its.ids
        const link = yield* base.write(
          ME,
          changes({
            relations: [{ name: "AFFECTS", from: { id: other }, to: { id }, quote: null }],
          }),
        )
        const relation = link.relations[0]?.id ?? ""
        yield* refusedBy(base.write(claude("s1"), changes({ remove: [other] })))
        yield* refusedBy(base.write(claude("s1"), changes({ remove: [relation] })))
        // What Claude says again of a relation of mine leaves it mine.
        const same = yield* base.write(
          claude("s1"),
          changes({
            relations: [{ name: "AFFECTS", from: { id: other }, to: { id }, quote: "x" }],
          }),
        )
        assert.deepStrictEqual([same.batch.changed, same.relations[0]?.proof.by], [0, "me"])

        yield* base.write(
          ME,
          changes({ things: [{ ...newThing("Pitfall", "Slow at night"), id: other }] }),
        )
        const now = yield* base.thing(other)
        assert.strictEqual(now?.proof.by, "me")
        // Where it was learned stays, and so does that it came from outside.
        assert.strictEqual(now?.proof.source, "session:1")
        assert.strictEqual(now?.proof.trust, "outside")
        yield* refusedBy(
          base.write(
            claude("s1"),
            changes({ things: [{ ...newThing("Pitfall", "Slow"), id: other }] }),
          ),
        )
        yield* base.write(ME, changes({ remove: [other] }))
        assert.isNull(yield* base.thing(other))
      }),
    )

    it.live("undoes what is as the write left it, and names what it kept", () =>
      Effect.gen(function* () {
        const { base, publish, place, key, start: startAgain } = yield* start
        publish(issue("7"))
        const first = yield* learned(base)
        const [service = "", pitfall = ""] = first.ids
        const changed = yield* base.write(
          claude("s2"),
          changes({
            things: [
              {
                ...newThing("Pitfall", "Retries charge three times", { fields: { cost: "low" } }),
                id: pitfall,
              },
              newThing("Service", "Mailer"),
            ],
            relations: [
              { name: "AFFECTS", from: { id: pitfall }, to: { id: service }, quote: null },
            ],
          }),
        )
        const [, mailer = ""] = changed.ids
        // I wrote on one of them in Neo4j itself.
        yield* place.hand(`${key}/${mailer}`, { text: "Sends letters" })
        assert.deepStrictEqual(yield* base.undo({ batch: changed.batch.id }), {
          restored: 2,
          kept: ["Mailer"],
        })
        const back = yield* base.thing(pitfall)
        assert.deepStrictEqual(
          [back?.title, back?.text, back?.fields, back?.proof.batch],
          ["Retries charge twice", "The gateway keeps no key.", { cost: "high" }, first.batch.id],
        )
        assert.deepStrictEqual((yield* base.counts).relations, { FOUND_IN: 1 })
        // What it kept can still be undone, once it is again as the write left it.
        assert.deepStrictEqual(yield* base.undo({ batch: changed.batch.id }), {
          restored: 0,
          kept: ["Mailer"],
        })
        yield* place.hand(`${key}/${mailer}`, { text: null })
        assert.deepStrictEqual(yield* base.undo({ batch: changed.batch.id }), {
          restored: 1,
          kept: [],
        })
        yield* Effect.flip(base.undo({ batch: changed.batch.id }))
        yield* Effect.flip(base.undo({ batch: "none" }))

        // A relation of another write stands on the service: neither goes.
        yield* base.write(
          ME,
          changes({
            relations: [{ name: "AFFECTS", from: { ref: REF }, to: { id: service }, quote: null }],
          }),
        )
        // The daemon started again since.
        const later = yield* startAgain
        const undone = yield* later.undo({ batch: first.batch.id })
        assert.sameMembers([...undone.kept], ["Payment", "Issue 7"])
        assert.deepStrictEqual((yield* later.counts).types, { Service: 1, Issue: 1 })
        assert.deepStrictEqual((yield* later.counts).relations, { AFFECTS: 1 })
      }),
    )

    it.live("undoes a removal, and all a session wrote", () =>
      Effect.gen(function* () {
        const { base, publish } = yield* start
        publish(issue("7"))
        const { ids } = yield* learned(base)
        const [, pitfall = ""] = ids
        const before = yield* base.page(pitfall)
        const going = yield* base.goingWith([pitfall, "nobody"])
        assert.deepStrictEqual(
          going.map(({ relation, from, to }) => [from, relation.name, to]),
          [["Retries charge twice", "FOUND_IN", "Issue 7"]],
        )
        assert.deepStrictEqual(yield* base.goingWith([going[0]?.relation.id ?? ""]), going)
        const removed = yield* base.write(ME, changes({ remove: [pitfall] }))
        assert.strictEqual(removed.batch.removed, 2)
        assert.isNull(yield* base.thing(pitfall))
        assert.deepStrictEqual(yield* base.undo({ batch: removed.batch.id }), {
          restored: 2,
          kept: [],
        })
        assert.deepStrictEqual(yield* base.page(pitfall), before)

        yield* base.write(claude("s1"), changes({ things: [newThing("Service", "Mailer")] }))
        yield* base.write(claude("s2"), changes({ things: [newThing("Service", "Search")] }))
        const undone = yield* base.undo({ session: "s1" })
        assert.deepStrictEqual(undone.kept, [])
        assert.deepStrictEqual((yield* base.counts).types, { Service: 1 })
      }),
    )

    it.live("undoes two removals in the order they were made, and loses no relation", () =>
      Effect.gen(function* () {
        const { base, publish } = yield* start
        publish(issue("7"))
        const { ids } = yield* learned(base)
        const [, pitfall = ""] = ids
        const before = yield* base.page(pitfall)
        const first = yield* base.write(ME, changes({ remove: [pitfall] }))
        const second = yield* base.write(ME, changes({ remove: ["tracker.issue:7"] }))
        assert.strictEqual((yield* base.undo({ batch: first.batch.id })).kept.length, 1)
        assert.strictEqual((yield* base.undo({ batch: second.batch.id })).restored, 1)
        assert.deepStrictEqual(yield* base.undo({ batch: first.batch.id }), {
          restored: 1,
          kept: [],
        })
        assert.deepStrictEqual(yield* base.page(pitfall), before)

        // One removed and written again by one write.
        const relation = before?.around.relations[0]?.id ?? ""
        const again = yield* base.write(
          claude("s1"),
          changes({
            remove: [relation],
            relations: [{ name: "FOUND_IN", from: { id: pitfall }, to: { ref: REF }, quote: "x" }],
          }),
        )
        assert.deepStrictEqual((yield* base.undo({ batch: again.batch.id })).kept, [])
        assert.deepStrictEqual(yield* base.page(pitfall), before)
      }),
    )

    it.live("brings back the copy of a tool's thing as its tool says it now", () =>
      Effect.gen(function* () {
        const { base, publish } = yield* start
        publish(issue("7"))
        yield* learned(base)
        const removed = yield* base.write(ME, changes({ remove: ["tracker.issue:7"] }))
        yield* Effect.sleep("300 millis")
        publish(issue("7", { title: "Issue 7, renamed" }))
        yield* base.write(ME, changes({ things: [newThing("Service", "Bell")] }))
        yield* Effect.sleep("300 millis")
        yield* base.undo({ batch: removed.batch.id })
        const now = yield* eventually(
          base.thing("tracker.issue:7"),
          (one) => one?.title === "Issue 7, renamed",
        )
        assert.strictEqual(now?.title, "Issue 7, renamed")
      }),
    )

    it.live("lets one of two Daives write on a thing at once, and tells the other", () =>
      Effect.gen(function* () {
        const { base, place, key } = yield* start
        const other = yield* graphWorld(key, place.neo4j, place.connected)
        for (let i = 0; i < 10; i++) {
          const { ids } = yield* base.write(
            claude("s1"),
            changes({ things: [newThing("Service", `Payment ${i}`)] }),
          )
          const [id = ""] = ids
          const [mine, its] = yield* Effect.all(
            [
              Effect.exit(
                base.write(ME, changes({ things: [{ ...newThing("Service", "Mine"), id }] })),
              ),
              Effect.exit(other.base.write(claude("s2"), changes({ remove: [id] }))),
            ],
            { concurrency: "unbounded" },
          )
          const now = yield* base.thing(id)
          // Whoever was told that it wrote did, and nobody wrote over it.
          assert.isFalse(mine._tag === "Success" && its._tag === "Success")
          assert.strictEqual(now === null, its._tag === "Success")
          if (mine._tag === "Success") assert.strictEqual(now?.title, "Mine")
        }
      }),
    )

    it.live("finds by meaning and by words, and by words alone without the model", () =>
      Effect.gen(function* () {
        const { base, world, place } = yield* start
        const { once, again, other } = place.said
        yield* base.write(
          ME,
          changes({ things: [newThing("Pitfall", once), newThing("Pitfall", other)] }),
        )
        const search = (words: string) => base.search({ words, type: null, limit: 5 })
        const close = yield* eventually(base.close("Pitfall", again), (all) => all.length > 0)
        assert.deepStrictEqual(
          close.map(({ title }) => title),
          [once],
        )
        assert.deepStrictEqual(yield* base.close("Service", again), [])
        const found = yield* search(again)
        assert.deepStrictEqual([titles(found)[0], found.meaning], [once, true])

        world.embeds = false
        const worded = yield* search(once.split(" ").at(-1) ?? "")
        assert.deepStrictEqual([titles(worded)[0], worded.meaning], [once, false])
        // The same title says the same thing, whatever its case and its accents.
        assert.strictEqual((yield* base.close("Pitfall", `${once.toUpperCase()}!`))[0]?.title, once)
        // Nothing typed is read as an operator of the full text.
        for (const odd of ['a:b AND (c OR "', "-+&& || ! ( ) { } [ ] ^ ~ * ? : \\ /", "", "NOT"]) {
          yield* search(odd)
        }
      }),
    )

    it.live("follows what my tools say of what it copied", () =>
      Effect.gen(function* () {
        const { base, publish, targets, gone } = yield* start
        publish(issue("7"), issue("8"))
        const { batch } = yield* base.write(
          claude("s1"),
          changes({
            targets: [REF, { ...REF, id: "8" }],
            summaries: [{ of: { ref: REF }, summary: "The payment is slow" }],
          }),
        )
        assert.strictEqual(batch.added, 2)
        const ring = base.write(ME, changes({ things: [newThing("Service", "Bell")] }))
        yield* ring
        // Its first look at everything, before anything moves.
        yield* Effect.sleep("300 millis")
        publish(
          issue("7", { title: "Issue 7, renamed", outside: true, values: { state: "Doing" } }),
        )
        gone.set("tracker.issue:8", issue("8", { values: { state: "Done" } }))
        targets.delete("tracker.issue:8")
        yield* ring
        const now = yield* eventually(
          base.thing("tracker.issue:7"),
          (one) => one?.title === "Issue 7, renamed",
        )
        assert.deepStrictEqual(
          [now?.target?.state, now?.summary, now?.proof.trust],
          ["Doing", "The payment is slow", "outside"],
        )
        const ended = yield* eventually(
          base.thing("tracker.issue:8"),
          (one) => one?.target?.state === "Done",
        )
        assert.strictEqual(ended?.target?.state, "Done")
        // An update of its tool is no change of the write's: it is undone.
        const undone = yield* base.undo({ batch: batch.id })
        assert.deepStrictEqual(undone.kept, [])
      }),
    )

    it.live("shows what an ontology would leave aside, and follows its new names", () =>
      Effect.gen(function* () {
        const { base, publish, file, key } = yield* start
        publish(issue("7"))
        const { ids, batch } = yield* learned(base)
        const [, pitfall = ""] = ids
        const ontology = ontologyOf(key)
        const next = {
          ...ontology,
          types: ontology.types.map((one) =>
            one.name === "Pitfall"
              ? { name: "Trap", description: one.description }
              : one.name === "Service"
                ? { ...one, name: "Program" }
                : one,
          ),
          relations: [
            { name: "SEEN_IN", description: "Seen in it.", from: ["Trap"], to: ["Issue"] },
          ],
        }
        const renames = [
          { what: "type" as const, from: "Pitfall", to: "Trap" },
          { what: "type" as const, from: "Service", to: "Program" },
          { what: "relation" as const, from: "FOUND_IN", to: "SEEN_IN" },
        ]
        const without = yield* base.preview(next, [])
        assert.sameMembers(
          without.misfits.map((one) => one.name),
          ["Pitfall", "Service", "FOUND_IN"],
        )
        // Its field is the only thing the new one has no place for.
        const withThem = yield* base.preview(next, renames)
        assert.deepStrictEqual(
          withThem.misfits.map((one) => [one.name, one.count]),
          [["Trap", 1]],
        )
        yield* base.rename(renames)
        yield* file.save(next, "d")
        assert.deepStrictEqual(yield* base.counts, {
          types: { Trap: 1, Program: 1, Issue: 1 },
          relations: { SEEN_IN: 1 },
        })
        const misfits = yield* base.list({ type: null, only: "misfits", after: 0 })
        assert.deepStrictEqual([titles(misfits), misfits.total], [["Retries charge twice"], 1])
        assert.strictEqual((yield* base.page(pitfall))?.around.relations[0]?.name, "SEEN_IN")
        // Two names may change places.
        yield* base.rename([
          { what: "type", from: "Trap", to: "Program" },
          { what: "type", from: "Program", to: "Trap" },
        ])
        assert.strictEqual((yield* base.thing(pitfall))?.type, "Program")
        // What was written before is still undone.
        assert.deepStrictEqual((yield* base.undo({ batch: batch.id })).kept, [])
        assert.deepStrictEqual((yield* base.counts).types, {})
      }),
    )

    it.live("lists by type, the latest first, and what contradicts", () =>
      Effect.gen(function* () {
        const { base } = yield* start
        const mine = yield* base.write(ME, changes({ things: [newThing("Service", "Payment")] }))
        const [id = ""] = mine.ids
        yield* Effect.sleep("5 millis")
        const its = yield* base.write(
          claude("s1"),
          changes({
            things: [newThing("Service", "Payments", { as: "$1" })],
            relations: [{ name: "CONTRADICTS", from: { as: "$1" }, to: { id }, quote: null }],
          }),
        )
        const [other = ""] = its.ids
        yield* base.write(claude("s1"), changes({ things: [newThing("Pitfall", "Slow")] }))
        const list = (type: string | null, only: "contradictions" | null) =>
          base.list({ type, only, after: 0 })
        assert.deepStrictEqual(titles(yield* list("Service", null)), ["Payments", "Payment"])
        assert.deepStrictEqual((yield* list(null, "contradictions")).total, 2)
        assert.deepStrictEqual((yield* base.page(id))?.contradicts, [other])
        assert.strictEqual((yield* base.home).contradictions, 2)
        assert.strictEqual((yield* base.around(id, 2)).things.length, 2)
      }),
    )

    it.live("makes writes sent together one after the other", () =>
      Effect.gen(function* () {
        const { base } = yield* start
        const mine = yield* base.write(ME, changes({ things: [newThing("Service", "Payment")] }))
        const [id = ""] = mine.ids
        yield* Effect.forEach(
          Array.from({ length: 8 }, (_, i) => i),
          (i) =>
            base.write(ME, changes({ things: [{ ...newThing("Service", `Payment ${i}`), id }] })),
          { concurrency: "unbounded" },
        )
        assert.strictEqual((yield* base.home).batches.length, 9)
        assert.deepStrictEqual((yield* base.counts).types, { Service: 1 })
      }),
    )

    it.live("tells nothing it wrote to another base of the same database", () =>
      Effect.gen(function* () {
        const { base, place, key } = yield* start
        yield* base.write(ME, changes({ things: [newThing("Service", "Payment")] }))
        const other = yield* graphWorld(`${key}-b`, place.neo4j, place.connected)
        const written = yield* other.base.write(
          ME,
          changes({ things: [newThing("Service", "Payment")] }),
        )
        assert.strictEqual(
          (yield* other.base.search({ words: "payment", type: null, limit: 9 })).things.length,
          1,
        )
        assert.deepStrictEqual((yield* other.base.counts).types, { Service: 1 })
        yield* other.base.undo({ batch: written.batch.id })
        assert.deepStrictEqual((yield* base.counts).types, { Service: 1 })
      }),
    )
  })
}
