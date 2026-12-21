import type { Link, TargetRef, TargetSnapshot } from "@daive/sdk/contracts"
import { Context, Effect, Layer, Stream, SubscriptionRef } from "effect"
import {
  type EndOfLink,
  endsOfKind,
  linksOf,
  linksTouching,
  type Mentioner,
  type ProducedBy,
  type PublishedTarget,
  publishedIn,
} from "../domain/linkIndex.ts"

/** What the index is built from. */
interface Sources {
  /** By target kind: what its plugin publishes now. */
  readonly published: ReadonlyMap<string, ReadonlyArray<PublishedTarget>>
  /** By run. */
  readonly produced: ReadonlyMap<string, ProducedBy>
  /** By target kind: how it reads its targets' ids in branch names. */
  readonly mentioners: ReadonlyMap<string, Mentioner>
}

interface State extends Sources {
  readonly links: ReadonlyArray<Link>
}

const indexed = (sources: Sources): State => ({
  ...sources,
  links: linksOf(
    [...sources.published.values()].flat(),
    [...sources.produced.values()],
    [...sources.mentioners.values()],
  ),
})

/**
 * The one index of links between targets, references only, in memory, rebuilt at start from the
 * publications (which carry the workspaces) and from the runs. A publication or a run replaces the
 * links it gave before; a publication taken away (its plugin unloaded) takes its links with it.
 */
export class Links extends Context.Service<
  Links,
  {
    /** Both directions (`ListLinks`). */
    readonly of: (ref: TargetRef) => Effect.Effect<ReadonlyArray<Link>>
    /** A run's `produced` link: put by the runs when a target is produced, and from their records at start. */
    readonly putProduced: (
      run: string,
      from: ReadonlyArray<TargetRef>,
      produced: TargetRef,
    ) => Effect.Effect<void>
    /** The run was purged: its `produced` links go with it. */
    readonly dropProduced: (run: string) => Effect.Effect<void>
    /** The catalog's: what a kind's plugin publishes now, replacing what it published before. */
    readonly putPublished: (
      kind: string,
      targets: ReadonlyArray<PublishedTarget>,
    ) => Effect.Effect<void>
    /** The publication of `kind` ended (its plugin was unloaded). */
    readonly dropPublished: (kind: string) => Effect.Effect<void>
    /** The catalog's: a kind that reads its ids in branch names, until `dropMentioner`. */
    readonly putMentioner: (mentioner: Mentioner) => Effect.Effect<void>
    readonly dropMentioner: (kind: string) => Effect.Effect<void>
    /** The other ends of the links of every target of `kind`, by its id (`endsOfKind`). */
    readonly endsOf: (kind: string) => Effect.Effect<ReadonlyMap<string, ReadonlyArray<EndOfLink>>>
    /** A published target by ref, when one is held. */
    readonly published: (ref: TargetRef) => Effect.Effect<TargetSnapshot | undefined>
    /** Every target its plugin publishes now of `kind`, in its order. */
    readonly publishedOfKind: (kind: string) => Effect.Effect<ReadonlyArray<TargetSnapshot>>
    /** The published targets linked `in` `workspace`, now and on every change. */
    readonly publishedIn: (workspace: string) => Stream.Stream<ReadonlyArray<TargetSnapshot>>
    /** Once per change of the index. */
    readonly changes: Stream.Stream<void>
  }
>()("@daive/core/server/catalog/Links") {
  static readonly layer = Layer.effect(
    Links,
    Effect.gen(function* () {
      const state = yield* SubscriptionRef.make<State>(
        indexed({ published: new Map(), produced: new Map(), mentioners: new Map() }),
      )
      const change = (f: (sources: Sources) => Sources) =>
        SubscriptionRef.update(state, (current) => indexed(f(current)))

      return Links.of({
        of: Effect.fn("catalog.Links.of")((ref) =>
          Effect.map(SubscriptionRef.get(state), ({ links }) => linksTouching(links, ref)),
        ),
        putProduced: Effect.fn("catalog.Links.putProduced")((run, from, produced) =>
          change((current) => {
            const before = current.produced.get(run)
            const made = [...(before?.produced ?? [])]
            if (!made.some((it) => it.kind === produced.kind && it.id === produced.id)) {
              made.push(produced)
            }
            return {
              ...current,
              produced: new Map(current.produced).set(run, { run, from, produced: made }),
            }
          }),
        ),
        dropProduced: Effect.fn("catalog.Links.dropProduced")((run) =>
          change((current) => {
            if (!current.produced.has(run)) return current
            const produced = new Map(current.produced)
            produced.delete(run)
            return { ...current, produced }
          }),
        ),
        putPublished: Effect.fn("catalog.Links.putPublished")((kind, targets) =>
          change((current) => ({
            ...current,
            published: new Map(current.published).set(kind, targets),
          })),
        ),
        dropPublished: Effect.fn("catalog.Links.dropPublished")((kind) =>
          change((current) => {
            const published = new Map(current.published)
            published.delete(kind)
            return { ...current, published }
          }),
        ),
        putMentioner: Effect.fn("catalog.Links.putMentioner")((mentioner) =>
          change((current) => ({
            ...current,
            mentioners: new Map(current.mentioners).set(mentioner.kind, mentioner),
          })),
        ),
        dropMentioner: Effect.fn("catalog.Links.dropMentioner")((kind) =>
          change((current) => {
            if (!current.mentioners.has(kind)) return current
            const mentioners = new Map(current.mentioners)
            mentioners.delete(kind)
            return { ...current, mentioners }
          }),
        ),
        endsOf: Effect.fn("catalog.Links.endsOf")((kind) =>
          Effect.map(SubscriptionRef.get(state), ({ links, published }) =>
            endsOfKind(links, [...published.values()].flat(), kind),
          ),
        ),
        published: Effect.fn("catalog.Links.published")((ref) =>
          Effect.map(
            SubscriptionRef.get(state),
            ({ published }) =>
              published.get(ref.kind)?.find(({ snapshot }) => snapshot.ref.id === ref.id)?.snapshot,
          ),
        ),
        publishedOfKind: Effect.fn("catalog.Links.publishedOfKind")((kind) =>
          Effect.map(SubscriptionRef.get(state), ({ published }) =>
            (published.get(kind) ?? []).map(({ snapshot }) => snapshot),
          ),
        ),
        publishedIn: (workspace) =>
          SubscriptionRef.changes(state).pipe(
            Stream.map(({ published }) => publishedIn([...published.values()].flat(), workspace)),
          ),
        changes: Stream.map(SubscriptionRef.changes(state), () => undefined),
      })
    }),
  )
}
