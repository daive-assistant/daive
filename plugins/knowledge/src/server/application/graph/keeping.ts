import { type TargetSnapshot, targetKey } from "@daive/sdk/contracts"
import { Catalog, type PluginSettings } from "@daive/sdk/server"
import { Effect, Queue, Ref, type Scope } from "effect"
import type { Ontology } from "../../../shared/index.ts"
import type { Embeddings } from "../../adapters/ollama.ts"
import { type Copy, updateOf } from "../../domain/copy.ts"
import { seenOf } from "../../domain/plan.ts"
import { heldOf, idOfTarget, keyOf } from "../../domain/record.ts"
import { STATEMENTS } from "../../domain/statements.ts"
import { wordsOf } from "../../domain/words.ts"
import type { OntologyFile } from "../../ports.ts"
import { readEmbeddings } from "../settings.ts"
import type { Access } from "./access.ts"
import type { Reads } from "./reads.ts"
import type { Writes } from "./writes.ts"

/** How often the base is looked at when nothing tells that it changed. */
const EVERY = "1 minute"
/** How many texts are sent at once to be embedded: few, for a machine that computes them slowly. */
const EMBEDDED_AT_ONCE = 8
/** How many targets of my tools are asked for at once. */
const ASKED_AT_ONCE = 500

/** What the copy of a target is made of: it is asked for in the base only when this changes. */
const saidOf = ({ title, label, url, stages, values, outside }: TargetSnapshot): string =>
  JSON.stringify([
    title,
    label,
    url,
    stages,
    values.state,
    values.status,
    values.labels,
    values.tags,
    outside,
  ])

/** What each published target said when the base at `place` was last asked about it, by its key. */
export interface Followed {
  readonly place: string
  readonly targets: ReadonlyMap<string, string>
}
export const NOTHING_FOLLOWED: Followed = { place: "", targets: new Map() }

/**
 * What the base needs and nobody asks for: the copies of the things of my tools follow what those
 * say of themselves, and the embeddings that are missing are computed. A quiet work: what fails is
 * tried again a minute later.
 */
export const keepBase = (parts: {
  readonly access: Access
  readonly file: OntologyFile
  readonly embeddings: Embeddings
  readonly reads: Reads
  readonly writes: Writes
  /** Emptied once an undo put things back: they are all asked for again. */
  readonly followed: Ref.Ref<Followed>
  /** Rung after each change of the base. */
  readonly bell: Queue.Dequeue<void>
  readonly changed: Effect.Effect<void>
}): Effect.Effect<void, never, Catalog | PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const { access, file, embeddings, reads, writes, followed, bell, changed } = parts
    const { run } = access
    const catalog = yield* Catalog
    const update = (ontology: Ontology, id: string, copy: Copy) =>
      Effect.gen(function* () {
        const { base } = ontology
        const held = yield* reads.held(ontology, [id])
        const one = held.get(id)
        const set = one === undefined ? null : updateOf(one, copy)
        if (one === undefined || set === null) return false
        yield* run(STATEMENTS.write, {
          base,
          seen: seenOf(base, [id], held),
          links: [],
          cut: [],
          gone: [],
          things: [{ key: keyOf(base, id), was: one.type, type: one.type, set }],
          relations: [],
        })
        return true
      })

    const follow = (ontology: Ontology) =>
      Effect.gen(function* () {
        const kinds = ontology.types.flatMap(({ from }) => from ?? [])
        const published = (yield* Effect.forEach(kinds, (kind) => catalog.targets(kind))).flat()
        const place = yield* access.placeOf(ontology.base)
        const last = yield* Ref.get(followed)
        const before: ReadonlyMap<string, string> = last.place === place ? last.targets : new Map()
        const now = new Map(published.map((one) => [targetKey(one.ref), saidOf(one)]))
        const moved = published.filter(({ ref }) => {
          const key = targetKey(ref)
          return before.get(key) !== now.get(key)
        })
        // One no longer listed (merged, closed) is asked of its kind once: how it ended.
        const refs = [
          ...moved.map(({ ref }) => ref),
          ...[...before.keys()].flatMap((key) => {
            const at = key.indexOf(":")
            const ref = { kind: key.slice(0, at), id: key.slice(at + 1) }
            return now.has(key) || !kinds.includes(ref.kind) ? [] : [ref]
          }),
        ]
        for (let at = 0; at < refs.length; at += ASKED_AT_ONCE) {
          const some = refs.slice(at, at + ASKED_AT_ONCE)
          const held = yield* reads.held(ontology, some.map(idOfTarget))
          for (const ref of some) {
            const id = idOfTarget(ref)
            if (!held.has(id)) continue
            const copy = yield* writes.copy(ontology, ref)
            if (copy === null) continue
            // Read again in its turn: a summary written meanwhile may have made it less trusted.
            const updated = yield* writes.inTurn(update(ontology, id, copy))
            if (updated) yield* changed
          }
        }
        // Emptied meanwhile, it stays so.
        yield* Ref.update(followed, (one) => (one === last ? { place, targets: now } : one))
      })

    /** Computes what is missing, a few at a time, until nothing is. */
    const embed = (ontology: Ontology) =>
      Effect.gen(function* () {
        const { base } = ontology
        const at = yield* readEmbeddings
        const model = at?.model ?? null
        while (true) {
          const nodes = yield* run(STATEMENTS.stale, { base, model, limit: EMBEDDED_AT_ONCE })
          const rows = nodes.flatMap((node) => {
            const one = heldOf(node, ontology)
            if (one === null) return []
            const had = one.props.daive_words
            return [
              {
                key: keyOf(base, one.id),
                had: typeof had === "string" ? had : "",
                words: wordsOf(one.props),
              },
            ]
          })
          if (rows.length === 0) return
          const texts = rows.map(({ words }) => words)
          const vectors =
            at === null ? null : yield* Effect.orElseSucceed(embeddings.of(at, texts), () => null)
          // Without a model, only the words a hand made wrong are put right.
          const ready = rows.flatMap((row, i) => {
            const vector = vectors?.[i] ?? null
            return vector === null && row.words === row.had
              ? []
              : [{ ...row, vector, model: vector === null ? null : model }]
          })
          if (ready.length === 0) return
          const [answer] = yield* writes.inTurn(run(STATEMENTS.embed, { rows: ready }))
          if ((answer?.done ?? 0) === 0 || rows.length < EMBEDDED_AT_ONCE) return
        }
      })

    const round = Effect.gen(function* () {
      const ontology = yield* file.usable
      yield* access.connected
      yield* follow(ontology)
      yield* embed(ontology)
    }).pipe(
      Effect.catch(() => Effect.void),
      Effect.withSpan("knowledge.Base.keep"),
    )

    yield* Effect.forever(
      Effect.andThen(round, Effect.timeoutOption(Queue.take(bell), EVERY)),
    ).pipe(Effect.forkScoped)
  })
