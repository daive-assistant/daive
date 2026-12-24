import { randomUUID } from "node:crypto"
import { issueText, Refused, type TargetRef, type Text } from "@daive/sdk/contracts"
import { Catalog, type RemoteError } from "@daive/sdk/server"
import { Clock, Effect, Fiber, Option, type Scope, Semaphore, Stream } from "effect"
import { KnowledgeMessages as M } from "../../../messages.ts"
import {
  type Batch,
  CONTRADICTS,
  type Ontology,
  RELATION_NAME,
  type Rename,
  THING_LABEL,
  TYPE_NAME,
  typeOfKind,
} from "../../../shared/index.ts"
import { mayHaveWritten, type Neo4j } from "../../adapters/neo4j.ts"
import type { KeptBatch } from "../../domain/batch.ts"
import { type Copy, copyOf } from "../../domain/copy.ts"
import { type Planned, planWrite } from "../../domain/plan.ts"
import { type Held, idOfTarget, keyOf, relationOf } from "../../domain/record.ts"
import { type Edge, STATEMENTS, type WriteParams } from "../../domain/statements.ts"
import { planUndo } from "../../domain/undo.ts"
import type { Base, Changes, EndWrite, NotWritten, OntologyFile, Writing } from "../../ports.ts"
import type { English } from "../agent/english.ts"
import type { Access } from "./access.ts"
import type { Journal } from "./journal.ts"
import type { Reads } from "./reads.ts"

/** How many titles of a write are kept to name it. */
const TITLES = 5

/** What a failed write says, and whether it may have been made all the same. */
interface Failure {
  readonly refused: Refused
  readonly unsure: boolean
}

export type Writes = Pick<Base, "write" | "undo" | "rename"> & {
  /** What the plugin writes by itself (copies, embeddings), in its turn too; not kept to be undone. */
  readonly inTurn: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  /** A target of my tools as the base copies it, `null` when the ontology or my tools have none. */
  readonly copy: (ontology: Ontology, ref: TargetRef) => Effect.Effect<Copy | null>
}

/**
 * The one door by which the base changes: one write at a time, each checked whole against the
 * ontology, kept so that it can be undone, sent once and never again.
 */
export const makeWrites = (parts: {
  readonly access: Access
  readonly neo4j: Neo4j
  readonly file: OntologyFile
  readonly journal: Journal
  readonly reads: Reads
  readonly english: English
  /** Told once the base changed. */
  readonly changed: Effect.Effect<void>
  /** Told once an undo put things back. */
  readonly restored: Effect.Effect<void>
}): Effect.Effect<Writes, never, Catalog | Scope.Scope> =>
  Effect.gen(function* () {
    const { access, neo4j, file, journal, reads, english, changed, restored } = parts
    const catalog = yield* Catalog
    const turn = yield* Semaphore.make(1)
    const inTurn = turn.withPermit
    const scope = yield* Effect.scope
    /**
     * In its turn and to its end, whoever asked for it gone or not: a page closed in the middle
     * would leave a write nobody knows the outcome of.
     */
    const toItsEnd = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A, E> =>
      Effect.flatMap(Effect.forkIn(inTurn(effect), scope), Fiber.join)

    // ——— What a write says when it fails ———
    const failureOf = (error: RemoteError, params: WriteParams): Failure => {
      const said = (message: Text, unsure = false): Failure => ({
        refused: new Refused({ message }),
        unsure,
      })
      if (mayHaveWritten(error)) return said(M.text("refused.maybeWritten"), true)
      if (error.code?.endsWith(".ArithmeticError") === true) return said(M.text("refused.moved"))
      if (error.code?.endsWith(".ConstraintValidationFailed") === true) {
        return said(M.text(params.gone.length > 0 ? "refused.linkedElsewhere" : "refused.moved"))
      }
      return error.reason === "failed"
        ? said(M.text("refused.failed"))
        : { refused: access.refusedOf(error), unsure: false }
    }
    const send = (params: WriteParams): Effect.Effect<void, Failure> =>
      Effect.gen(function* () {
        const at = yield* Effect.mapError(access.connected, (refused) => ({
          refused,
          unsure: false,
        }))
        yield* Effect.mapError(neo4j.run(at, STATEMENTS.write, params), (error) =>
          failureOf(error, params),
        )
      })

    const notWritten = (refused: Refused): NotWritten => ({
      _tag: "NotWritten",
      refused,
      reason:
        refused.issues === undefined
          ? english.say(refused.message)
          : [
              english.say(M.text("refused.notWritten")),
              ...english.issues(refused.issues).map((issue) => `- ${issue}`),
            ].join("\n"),
    })

    // ——— The things of my tools ———
    const copy: Writes["copy"] = (ontology, ref) =>
      Effect.gen(function* () {
        const type = typeOfKind(ontology, ref.kind)
        if (type === undefined) return null
        const published = yield* catalog.targets(ref.kind)
        const found =
          published.find((one) => one.ref.id === ref.id) ??
          // One its plugin no longer lists, a merge request that was merged: asked of its kind.
          Option.getOrUndefined(yield* Effect.option(catalog.resolve(ref)))
        if (found === undefined) return null
        const kinds = yield* Stream.runHead(catalog.changes)
        const title = Option.getOrUndefined(kinds)
          ?.targetKinds.find((one) => one.kind === ref.kind)
          ?.fields.find((field) => field.name === "title")
        return copyOf(found, type.name, title?.trust ?? "outside")
      })

    // ——— Writing ———
    const endsOf = (changes: Changes): ReadonlyArray<EndWrite> => [
      ...changes.relations.flatMap(({ from, to }) => [from, to]),
      ...changes.summaries.map(({ of }) => of),
      ...changes.targets.map((ref) => ({ ref })),
    ]

    /** Everything the plan is made of, read in the base and in my tools. */
    const planned = (ontology: Ontology, writing: Writing, changes: Changes, batch: string) =>
      Effect.gen(function* () {
        const { base } = ontology
        const ends = endsOf(changes)
        const refs = ends.flatMap((end) => ("ref" in end ? [end.ref] : []))
        const named = [
          ...changes.things.flatMap(({ id }) => (id === null ? [] : [id])),
          ...ends.flatMap((end) => ("id" in end ? [end.id] : [])),
          ...refs.map(idOfTarget),
          ...changes.remove,
        ]
        const held = yield* reads.held(ontology, named)
        const keys = (ids: Iterable<string>) => [...new Set(ids)].map((id) => keyOf(base, id))
        const edges: ReadonlyArray<Edge> = [
          ...(changes.relations.length === 0
            ? []
            : yield* access.run(STATEMENTS.relations, {
                base,
                keys: keys(ends.flatMap((end) => ("as" in end ? [] : [idOfEnd(end)]))),
                among: true,
              })),
          ...(yield* reads.going(ontology, changes.remove, held)),
        ]
        // What a removed relation leads to is named and stood on too.
        const far = edges.flatMap(({ from, to }) => [from, to]).filter((id) => !held.has(id))
        const all = new Map([...held, ...(yield* reads.held(ontology, far))])
        const copies = new Map<string, Copy>()
        for (const ref of refs) {
          const id = idOfTarget(ref)
          if (held.has(id) || copies.has(id)) continue
          const one = yield* copy(ontology, ref)
          if (one !== null) copies.set(id, one)
        }
        // Later than all it stands on, whatever the clock says: that is how another write sees it.
        const last = [...all.values()].map(({ props }) => Number(props.daive_at ?? 0))
        const at = Math.max(
          yield* Clock.currentTimeMillis,
          ...[...last, ...edges.map((edge) => edge.at)].map((one) => one + 1),
        )
        const plan = planWrite({
          ontology,
          stamp: { writing, at, batch },
          changes,
          held: all,
          edges: edges.filter((edge, i) => edges.findIndex(({ id }) => id === edge.id) === i),
          copies,
          newIds: {
            things: changes.things.map(({ type }) => `${type.toLowerCase()}-${shortId()}`),
            relations: changes.relations.map(() => `rel-${shortId()}`),
          },
        })
        if ("issues" in plan) {
          const [first, ...rest] = plan.issues
          return yield* new Refused({
            message:
              first === undefined || rest.length > 0
                ? M.text("refused.notWritten")
                : issueText(first),
            issues: plan.issues,
          })
        }
        return { plan, at }
      })

    const write: Base["write"] = Effect.fn("knowledge.Base.write")(function* (
      writing: Writing,
      changes: Changes,
    ) {
      const saying = <A>(effect: Effect.Effect<A, Refused>) => Effect.mapError(effect, notWritten)
      const ontology = yield* saying(file.usable)
      yield* saying(access.ready)
      const id = `${(yield* Clock.currentTimeMillis).toString(36)}-${shortId()}`
      const { plan, at } = yield* saying(planned(ontology, writing, changes, id))
      const batch = batchOf({ id, at, writing, plan })
      const wrote = {
        batch,
        ids: plan.ids,
        relations: plan.edges.map((edge) => relationOf(edge, ontology)),
      }
      // Everything it says is there already.
      if (plan.things.length + plan.relations.length === 0) return wrote
      const place = yield* saying(access.placeOf(ontology.base))
      yield* journal.keep({
        version: 1,
        place,
        batch,
        things: plan.things,
        relations: plan.relations,
      })
      yield* send(plan.params).pipe(
        Effect.tapError(({ unsure }) => (unsure ? changed : journal.drop(id))),
        Effect.mapError(({ refused }) => notWritten(refused)),
      )
      yield* changed
      return wrote
    }, toItsEnd)

    // ——— Undoing ———
    const undoOne = (ontology: Ontology, kept: KeptBatch) =>
      Effect.gen(function* () {
        const { base } = ontology
        const ids = [
          ...kept.things.map(({ id }) => id),
          ...kept.relations.flatMap(({ from, to }) => [from, to]),
        ]
        const things: ReadonlyMap<string, Held> = yield* reads.held(ontology, ids)
        const edges = yield* access.run(STATEMENTS.relations, {
          base,
          keys: [...new Set(ids)].map((id) => keyOf(base, id)),
          among: false,
        })
        const plan = planUndo(base, kept, { things, edges })
        if (plan.params !== null) {
          yield* Effect.mapError(send(plan.params), ({ refused }) => refused)
        }
        yield* journal.undone(kept.batch, plan.left)
        // A copy of a tool's thing that is back may be behind what its tool says.
        yield* restored
        return plan
      })

    const undo: Base["undo"] = Effect.fn("knowledge.Base.undo")(function* (
      what: { readonly batch: string } | { readonly session: string },
    ) {
      const ontology = yield* file.usable
      const all = yield* journal.at(yield* access.placeOf(ontology.base))
      const found = all.filter(({ batch }) =>
        "batch" in what ? batch.id === what.batch : batch.session === what.session,
      )
      if (found.length === 0) return yield* new Refused({ message: M.text("refused.noBatch") })
      const left = found.filter(({ batch }) => !batch.undone)
      if (left.length === 0) {
        return yield* new Refused({ message: M.text("refused.undoneAlready") })
      }
      // The newest first: each finds the base as it left it.
      const undone = yield* Effect.forEach(left, (one) => undoOne(ontology, one)).pipe(
        Effect.ensuring(changed),
      )
      return {
        restored: undone.reduce((sum, { restored }) => sum + restored, 0),
        kept: [...new Set(undone.flatMap(({ kept }) => kept))],
      }
    }, toItsEnd)

    const rename: Base["rename"] = Effect.fn("knowledge.Base.rename")(function* (
      renames: ReadonlyArray<Rename>,
    ) {
      if (renames.length === 0) return
      const bad = renames.find(({ what, from, to }) =>
        [from, to].some((name) =>
          what === "type"
            ? !TYPE_NAME.test(name) || name === THING_LABEL
            : !RELATION_NAME.test(name) || name === CONTRADICTS,
        ),
      )
      if (bad !== undefined) {
        const { from, to } = bad
        return yield* new Refused({ message: M.text("ontology.badRename", { from, to }) })
      }
      // Not `usable`: what is wrong with the ontology may be what the save repairs.
      const { document } = yield* file.now
      if (document === null) return
      const { base } = document
      const at = yield* access.connected
      const named = (what: Rename["what"]) =>
        renames.flatMap(({ what: one, from, to }) => (one === what ? [{ from, to }] : []))
      yield* Effect.mapError(
        neo4j.run(at, STATEMENTS.rename, {
          base,
          types: named("type"),
          relations: named("relation"),
        }),
        (error) =>
          mayHaveWritten(error)
            ? new Refused({ message: M.text("refused.maybeWritten") })
            : access.refusedOf(error),
      )
      yield* journal.rename(yield* access.placeOf(base), renames)
      yield* changed
    }, toItsEnd)

    return { write, undo, rename, inTurn, copy }
  })

const shortId = (): string => randomUUID().replaceAll("-", "").slice(0, 10)

const idOfEnd = (end: { readonly id: string } | { readonly ref: TargetRef }): string =>
  "id" in end ? end.id : idOfTarget(end.ref)

const batchOf = (given: {
  readonly id: string
  readonly at: number
  readonly writing: Writing
  readonly plan: Planned
}): Batch => {
  const { id, at, writing, plan } = given
  const all = [...plan.things, ...plan.relations]
  const mine = plan.things.filter(({ after }) => after === null || !("daive_kind" in after.props))
  return {
    id,
    at,
    by: writing.by,
    session: writing.session,
    source: writing.source,
    added: all.filter(({ before }) => before === null).length,
    changed: all.filter(({ before, after }) => before !== null && after !== null).length,
    removed: all.filter(({ after }) => after === null).length,
    titles: (mine.length > 0 ? mine : plan.relations.length > 0 ? plan.relations : plan.things)
      .slice(0, TITLES)
      .map(({ title }) => title),
    undone: false,
  }
}
