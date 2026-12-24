import type { Refused, TargetRef, Trust, Value } from "@daive/sdk/contracts"
import type { Effect, Stream } from "effect"
import type {
  Author,
  BaseState,
  Batch,
  Found,
  Graph,
  Home,
  Ontology,
  OntologyPreview,
  OntologyState,
  Relation,
  Rename,
  Thing,
  ThingPage,
  Undone,
} from "../shared/index.ts"

/**
 * What the parts of the server side ask of each other. `OntologyFile` and `Base` are made by the
 * graph's side (`application/graph/`), used by the RPCs, the tools and the agent's side.
 */

/** The ontology's file, the truth: read again as soon as it changes. */
export interface OntologyFile {
  /** At once, then on every change. */
  readonly changes: Stream.Stream<OntologyState>
  readonly now: Effect.Effect<OntologyState>
  /** The document when it reads and has no issue; else refused, with why. What every read and write goes by. */
  readonly usable: Effect.Effect<Ontology, Refused>
  /** Writes the file, checked. `base`: the digest it was read with, `null` for a first one. */
  readonly save: (document: Ontology, base: string | null) => Effect.Effect<OntologyState, Refused>
}

/** Who writes, and from what: the proof put on everything of a write. */
export interface Writing {
  readonly by: Author
  readonly session: string | null
  readonly source: string | null
  readonly trust: Trust
}

/** A thing to write. `id` null: a new one. */
export interface ThingWrite {
  readonly id: string | null
  /** The name relations of the same write call it by. */
  readonly as: string | null
  readonly type: string
  readonly title: string
  readonly text: string | null
  readonly summary: string | null
  readonly fields: Readonly<Record<string, Value>>
  readonly quote: string | null
}

/** An end of a relation: the id of a thing, a name of the same write (`$1`), or a target of my tools. */
export type EndWrite =
  | { readonly id: string }
  | { readonly as: string }
  | { readonly ref: TargetRef }

export interface RelationWrite {
  readonly name: string
  readonly from: EndWrite
  readonly to: EndWrite
  readonly quote: string | null
}

/** One write, all of it or nothing. */
export interface Changes {
  readonly things: ReadonlyArray<ThingWrite>
  readonly relations: ReadonlyArray<RelationWrite>
  /** Short summaries of things of my tools. */
  readonly summaries: ReadonlyArray<{ readonly of: EndWrite; readonly summary: string }>
  /** Targets to copy in the base, related to nothing yet. */
  readonly targets: ReadonlyArray<TargetRef>
  /** Ids of things and of relations. */
  readonly remove: ReadonlyArray<string>
}

/**
 * What a write gave: the id of each of `things` and each of `relations`, in their order. A write
 * that changes nothing has a batch of zeros, which is not kept.
 */
export interface Wrote {
  readonly batch: Batch
  readonly ids: ReadonlyArray<string>
  readonly relations: ReadonlyArray<Relation>
}

/** Why a write is not made: for me (`message`) and for Claude (`reason`, English, says how to fix it). */
export interface NotWritten {
  readonly _tag: "NotWritten"
  readonly refused: Refused
  readonly reason: string
}

/** What a query of Claude gave: values as JSON, the embeddings left out. */
export interface Rows {
  readonly columns: ReadonlyArray<string>
  readonly rows: ReadonlyArray<ReadonlyArray<Value>>
  readonly cut: boolean
}

/** A relation, with the title of each of its ends (its id when it has none). */
export interface TitledRelation {
  readonly relation: Relation
  readonly from: string
  readonly to: string
}

/** The graph in the person's Neo4j: every read and the one door of every write. */
export interface Base {
  /** At once, then when it changes; looked at again every 30 s while somebody looks. */
  readonly state: Stream.Stream<BaseState>
  /** The origin of the address the settings say. */
  readonly origin: Effect.Effect<string>
  /** Once each time the base or the ontology changed, as far as Daive knows. */
  readonly changes: Stream.Stream<void>
  /** What the home page says of the graph. */
  readonly home: Effect.Effect<
    Pick<Home, "state" | "counts" | "latest" | "contradictions" | "misfits" | "batches" | "meaning">
  >
  /** How many of each type and of each relation, by name. */
  readonly counts: Effect.Effect<
    {
      readonly types: Readonly<Record<string, number>>
      readonly relations: Readonly<Record<string, number>>
    },
    Refused
  >

  readonly search: (query: {
    readonly words: string
    readonly type: string | null
    readonly limit: number
  }) => Effect.Effect<Found, Refused>
  readonly list: (query: {
    readonly type: string | null
    readonly only: "contradictions" | "misfits" | null
    readonly after: number
  }) => Effect.Effect<{ readonly things: Found["things"]; readonly total: number }, Refused>
  /** The id of what `end` names: an id, a reference, a URL. `null` when the base has no such thing. */
  readonly find: (end: string) => Effect.Effect<string | null, Refused>
  readonly thing: (id: string) => Effect.Effect<Thing | null, Refused>
  readonly page: (id: string) => Effect.Effect<ThingPage | null, Refused>
  readonly around: (id: string, steps: 1 | 2) => Effect.Effect<Graph, Refused>
  /**
   * The relations that go when `ids`, things and relations, are removed: those they name, and every
   * one of the things they name, whatever their number. Each once; an id the base has not gives none.
   */
  readonly goingWith: (
    ids: ReadonlyArray<string>,
  ) => Effect.Effect<ReadonlyArray<TitledRelation>, Refused>
  /** Claude's own Cypher, read only: `reason` says why it was not run. */
  readonly query: (cypher: string) => Effect.Effect<Rows, { readonly reason: string }>
  /** The ids of the things of `type` the base has, of those of my tools. */
  readonly known: (refs: ReadonlyArray<TargetRef>) => Effect.Effect<ReadonlySet<string>, Refused>

  /**
   * The things of `type` close to `text` (its title on the first line, then what it says), the
   * closest first: what a new one may repeat. By the title alone when the model does not answer.
   */
  readonly close: (
    type: string,
    text: string,
  ) => Effect.Effect<ReadonlyArray<{ readonly id: string; readonly title: string }>, Refused>
  /**
   * Writes `changes`, checked whole against the ontology, in one transaction, sent once, and keeps
   * what it needs to undo it. What I wrote is changed and removed by me alone.
   */
  readonly write: (writing: Writing, changes: Changes) => Effect.Effect<Wrote, NotWritten>
  readonly undo: (
    what: { readonly batch: string } | { readonly session: string },
  ) => Effect.Effect<Undone, Refused>

  /** What `document` would leave aside of what the base holds. */
  readonly preview: (
    document: Ontology,
    renames: ReadonlyArray<Rename>,
  ) => Effect.Effect<OntologyPreview>
  /** The things and the relations take their new names. */
  readonly rename: (renames: ReadonlyArray<Rename>) => Effect.Effect<void, Refused>
}
