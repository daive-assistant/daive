import {
  type DeclaredStore,
  type EventKind,
  literal,
  type TargetRef,
  type WorkspaceChoice,
} from "@daive/sdk/contracts"
import type { LinkDecl, Row, RowQuery, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { Cause, Effect, Exit, FileSystem, Layer, Stream, SubscriptionRef } from "effect"
import { CatalogLive, CatalogSources } from "../../../src/server/catalog/index.ts"
import { Home } from "../../../src/server/platform/index.ts"
import { ToolRegistry } from "../../../src/server/sessions/index.ts"
import { WorkspacesLive } from "../../../src/server/workspaces/index.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"

/** An entity of a test kind: where it is, on what branch, what it links to. */
export interface Item {
  readonly id: string
  readonly workspace?: string
  readonly branch?: string
  readonly links?: ReadonlyArray<LinkDecl>
}

/**
 * A kind of target of the plugin `plugin`, by its local name `kind`, reading `Item`s; its whole
 * name is `<plugin>.<kind>`, which its `parse` reads (`<plugin>.<kind>:<id>`).
 */
export const itemKind = (
  plugin: string,
  kind: string,
  overrides: Partial<TargetKind<Item>> = {},
): TargetKind<Item> => {
  const whole = `${plugin}.${kind}`
  return {
    kind,
    label: literal(kind),
    plural: literal(`${kind}s`),
    trust: "team",
    fields: {},
    identify: (item) => ({
      id: item.id,
      label: `${whole}:${item.id}`,
      title: `Title ${item.id}`,
      url: null,
      href: null,
      name: item.id,
    }),
    values: () => ({}),
    branchOf: (item) => item.branch ?? null,
    resolve: (id) => Effect.succeed({ id }),
    parse: (text) =>
      Effect.succeed(
        text.startsWith(`${whole}:`) ? { kind: whole, id: text.slice(whole.length + 1) } : null,
      ),
    workspaceFor: (item): WorkspaceChoice =>
      item.workspace === undefined
        ? { _tag: "Nowhere", reason: literal("nowhere") }
        : { _tag: "Found", workspace: item.workspace },
    links: (item) => item.links ?? [],
    ...overrides,
  }
}

export const ref = (kind: string, id: string): TargetRef => ({ kind, id })

/**
 * What the app gives the catalog, held by the test: the rows of each plugin's store by kind
 * (`<owner>/<kind>`), the kinds of event and the stores declared now.
 */
export interface Sources {
  readonly rows: SubscriptionRef.SubscriptionRef<ReadonlyMap<string, ReadonlyArray<Row>>>
  readonly eventKinds: SubscriptionRef.SubscriptionRef<ReadonlyArray<EventKind>>
  readonly stores: SubscriptionRef.SubscriptionRef<ReadonlyArray<DeclaredStore>>
}

/** The rows of `owner`'s kind `kind` the test's store holds now. */
export const setRows = (sources: Sources, owner: string, kind: string, rows: ReadonlyArray<Row>) =>
  SubscriptionRef.update(sources.rows, (held) => new Map(held).set(`${owner}/${kind}`, rows))

/** The `CatalogSources` of `sources`: a query reads the rows of its kind, `where` aside. */
const sourcesLayer = (sources: Sources) =>
  Layer.succeed(
    CatalogSources,
    CatalogSources.of({
      rows: (owner: string, query: RowQuery) =>
        SubscriptionRef.changes(sources.rows).pipe(
          Stream.map((held) => held.get(`${owner}/${query.kind}`) ?? []),
        ),
      eventKinds: SubscriptionRef.changes(sources.eventKinds),
      stores: SubscriptionRef.changes(sources.stores),
      schemas: Stream.concat(Stream.make([]), Stream.never),
      variables: Stream.concat(Stream.make([]), Stream.never),
    }),
  )

/**
 * The catalog of a Daive whose home is in `directory`, with the contexts it needs built by hand:
 * real workspaces over real git (the core `workspace` and `worktree` kinds read them), the sessions'
 * tool registry, and `sources` in place of the store and the events.
 */
export const catalogAt = (directory: string, sources: Sources) =>
  CatalogLive.pipe(
    Layer.provideMerge(Layer.mergeAll(WorkspacesLive, ToolRegistry.layer, sourcesLayer(sources))),
    Layer.provideMerge(WorkspacePortsAt(directory)),
    Layer.provideMerge(Home.layerAt(`${directory}/home`)),
  )

/**
 * Runs `test` with the catalog of a fresh home, the sources it reads, and a folder of its own for
 * what it makes (`<directory>/home` is the home).
 */
export const withCatalog = <A, E, R>(
  test: (sources: Sources, directory: string) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const directory = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "daive-catalog-" }),
    )
    const sources: Sources = {
      rows: yield* SubscriptionRef.make<ReadonlyMap<string, ReadonlyArray<Row>>>(new Map()),
      eventKinds: yield* SubscriptionRef.make<ReadonlyArray<EventKind>>([]),
      stores: yield* SubscriptionRef.make<ReadonlyArray<DeclaredStore>>([]),
    }
    return yield* test(sources, directory).pipe(Effect.provide(catalogAt(directory, sources)))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The message a registration died with, or `null` when it did not die. */
export const defectOf = <A, E>(exit: Exit.Exit<A, E>): string | null => {
  if (Exit.isSuccess(exit) || !Cause.hasDies(exit.cause)) return null
  const defect = Cause.squash(exit.cause)
  return defect instanceof Error ? defect.message : String(defect)
}
