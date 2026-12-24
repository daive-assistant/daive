import {
  type ActionDef,
  type ActionKindInfo,
  ANY_KIND,
  builtinFields,
  type CatalogSnapshot,
  CUSTOM_OWNER,
  type DeclaredStore,
  type EventKind,
  effectiveBindings,
  type FieldInfo,
  FieldReadFailed,
  type FilterInfo,
  fieldValueOf,
  fingerprint,
  isDaivePage,
  issueText,
  type Launchable,
  LaunchMessages,
  type Link,
  type LinkCertainty,
  type LinkedEnd,
  type LinkedTarget,
  launchableIssues,
  launchableOfAction,
  movedIn,
  type NamedSchema,
  type OperationInfo,
  operationToolName,
  otherEndOf,
  type ProjectVariable,
  type ReadRequest,
  type ReadResult,
  type ReadState,
  Refused,
  type RelatedSection,
  type RelationItem,
  readKeyOf,
  type SessionToolInfo,
  type StageTrait,
  type Subject,
  summaryOf,
  type TargetGroup,
  type TargetKindInfo,
  type TargetLookup,
  TargetMissing,
  type TargetRef,
  type TargetSnapshot,
  type TargetSummary,
  TargetsMessages,
  TargetUnreachable,
  type Text,
  type Value,
  type ViewInfo,
  variablesNamed,
} from "@daive/sdk/contracts"
import type { ActionKind, OperationSpec, Row, TargetKind } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  type Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { type RegisteredTool, ToolRegistry } from "../../sessions/index.ts"
import { Workspaces } from "../../workspaces/index.ts"
import type { DeclaredLink, EndOfLink, PublishedTarget } from "../domain/linkIndex.ts"
import {
  actionKindProblem,
  operationProblem,
  publishProblem,
  relationAllowed,
  targetKindProblem,
  wholeName,
} from "../domain/registryChecks.ts"
import {
  itemOfSchema,
  itemOfTarget,
  itemsOfRows,
  namedItem,
  rowsNamed,
  searched,
  uniqueItems,
} from "../domain/relations.ts"
import { CatalogSources } from "../ports/CatalogSources.ts"
import { Links } from "./Links.ts"
import { type AnyOperation, type OperationDeps, Operations } from "./Operations.ts"

/** How long a source may take to read a target or a lazy field. */
export const READ_TIMEOUT = "15 seconds"

/** How long the link index stays quiet before `linkedOf` gives the ends again. */
export const LINKED_QUIET = "300 millis"

/**
 * A reference a declared link names that parsed to no target is tried again once a kind that
 * parses registers after it, then no sooner than this after its last retry.
 */
export const UNPARSED_RETRY = "1 hour"

/** The other end of a declared link named by reference, as it last parsed. */
interface ParsedEnd {
  readonly ref: TargetRef | null
  /** The kinds that parse, counted when it was parsed: a later one may know it. */
  readonly parsers: number
  /** When it was last tried again, `null` before any retry. */
  readonly retriedAt: number | null
}

// biome-ignore lint/suspicious/noExplicitAny: a registry of kinds of any entity
type AnyTargetKind = TargetKind<any>

interface RegisteredTarget {
  readonly owner: string
  /** Its whole name: `<owner>.<kind>`, or the core's local name. */
  readonly whole: string
  readonly kind: AnyTargetKind
  /** The views the person added (`TargetKind.addedViews`), as last given. */
  readonly added: ReadonlyArray<ViewInfo>
  /** The filters the person made (`TargetKind.addedFilters`), as last given. */
  readonly filters: ReadonlyArray<FilterInfo>
  /** The groups its plugin offers (`TargetKind.groups`), as last given. */
  readonly groups: ReadonlyArray<TargetGroup>
}

/** What the spaces follow of one kind (`TargetKind.follow`). */
export interface Followed {
  readonly groups: ReadonlyArray<string>
  readonly views: ReadonlyArray<string>
  readonly targets: ReadonlyArray<{ readonly id: string; readonly label: string | null }>
}

/** How many references of links are parsed at once. */
const PARSED_AT_ONCE = 6

const FOLLOWS_NOTHING: Followed = { groups: [], views: [], targets: [] }

interface RegisteredAction {
  readonly owner: string
  readonly kind: ActionKind
  readonly definitions: ReadonlyArray<ActionDef>
  /** Those it does not list (`ActionKind.unlisted`). */
  readonly unlisted: ReadonlyArray<ActionDef>
}

interface RegisteredOperation {
  readonly owner: string
  /** With its whole id and its kind's whole name. */
  readonly operation: AnyOperation
}

/** One kind's publication, snapshotted. */
export interface PublishedKind {
  readonly kind: string
  /** The plugin that publishes it (`core` for the core's kinds). */
  readonly owner: string
  readonly info: TargetKindInfo
  readonly targets: ReadonlyArray<TargetSnapshot>
}

interface Publication {
  readonly owner: string
  readonly entities: ReadonlyArray<unknown>
}

/** Everything registered now, by whole name, each entry until its scope closes. */
interface Registry {
  readonly targetKinds: ReadonlyMap<string, RegisteredTarget>
  readonly actionKinds: ReadonlyMap<string, RegisteredAction>
  readonly operations: ReadonlyMap<string, RegisteredOperation>
  /** What a run's body may call: a function and an operation may have the same id. */
  readonly functions: ReadonlyMap<string, RegisteredOperation>
  /** By target kind: the entities its plugin holds now. */
  readonly publications: ReadonlyMap<string, Publication>
}

const EMPTY_REGISTRY: Registry = {
  targetKinds: new Map(),
  actionKinds: new Map(),
  operations: new Map(),
  functions: new Map(),
  publications: new Map(),
}

const withEntry = <V>(map: ReadonlyMap<string, V>, key: string, value: V) =>
  new Map(map).set(key, value)

const withoutEntry = <V>(map: ReadonlyMap<string, V>, key: string) => {
  const next = new Map(map)
  next.delete(key)
  return next
}

/** The fixed views of a kind, then those the person added whose id no fixed view takes. */
const viewsOfKind = (registered: RegisteredTarget): ReadonlyArray<ViewInfo> => {
  const fixed = registered.kind.views ?? []
  const taken = new Set(fixed.map((view) => view.id))
  const added = registered.added.filter((view) => {
    if (taken.has(view.id)) return false
    taken.add(view.id)
    return true
  })
  return [...fixed, ...added.map((view) => ({ ...view, custom: true }))]
}

/** Who has a target, when its kind says someone has. */
const whoIn = (who: string | null | undefined) =>
  who === undefined || who === null || who === "" ? {} : { who }

/** The filters a kind gives, the first of each id kept. */
const uniqueFilters = (filters: ReadonlyArray<FilterInfo>): ReadonlyArray<FilterInfo> =>
  filters.filter((one, index) => filters.findIndex((other) => other.id === one.id) === index)

/**
 * What the web knows of a kind. Its events are the kinds of event declared about its entity: a
 * target kind declares none of its own.
 */
const kindInfoOf = (
  registered: RegisteredTarget,
  events: ReadonlyArray<EventKind>,
): TargetKindInfo => {
  const { owner, whole, kind } = registered
  return {
    kind: whole,
    plugin: owner,
    label: kind.label,
    plural: kind.plural,
    ...(kind.modelName === undefined ? {} : { modelName: kind.modelName }),
    fields: [
      ...builtinFields(kind.trust),
      ...Object.entries(kind.fields).map(
        ([name, field]): FieldInfo => ({
          name,
          type: field.type,
          label: field.label,
          description: field.description,
          trust: field.trust,
          lazy: field.read !== undefined,
          builtin: false,
        }),
      ),
    ],
    stages: kind.stages ?? [],
    hasBranch: kind.branchOf !== undefined,
    parses: kind.parse !== undefined,
    events: events.filter((event) => event.entity === whole),
    views: viewsOfKind(registered),
    // Absent when the kind offers none: the editors then say nothing of filters.
    ...(kind.addedFilters === undefined ? {} : { filters: registered.filters }),
    ...(kind.groups === undefined
      ? {}
      : {
          groups: {
            label: kind.groups.label,
            plural: kind.groups.plural,
            items: registered.groups,
          },
        }),
    ...(kind.session === undefined ? {} : { session: kind.session }),
  }
}

const operationInfoOf = (owner: string, operation: AnyOperation): OperationInfo => ({
  id: operation.id,
  plugin: owner,
  kind: operation.kind,
  ...(operation.targetless === true ? { targetless: true } : {}),
  label: operation.label,
  description: operation.description,
  inputs: operation.inputs,
  outputs: operation.outputs,
  effect: operation.effect,
  // A write asks, on its own preview or on the core's.
  confirm: operation.effect === "write" || operation.confirm !== undefined,
  trust: operation.trust,
})

/**
 * The plugins' own session tools that have a label or that an action may name, the operations'
 * derived tools left out: `operations` (whole ids) lists those.
 */
export const sessionToolsOf = (
  registered: ReadonlyArray<RegisteredTool>,
  operations: ReadonlyArray<string>,
): ReadonlyArray<SessionToolInfo> => {
  const derived = new Set(operations.map(operationToolName))
  return registered
    .filter(
      ({ name, tool }) => !derived.has(name) && (tool.label !== undefined || tool.offered === true),
    )
    .map(({ owner, name, tool }) => ({
      id: `${owner}.${tool.name}`,
      name,
      plugin: owner,
      label: tool.label ?? null,
      description: tool.description,
      writes: tool.writes === true,
      offered: tool.offered === true,
      everywhere: tool.everywhere === true,
      ...(tool.confirm === undefined ? {} : { confirm: true }),
    }))
    .toSorted((a, b) => a.id.localeCompare(b.id))
}

/**
 * The page of Daive where I edit `def` (`ActionKind.editorOf`), when its kind gives one that is a
 * page of Daive. A kind whose `editorOf` throws gives none, as one that names a URL.
 */
const editorOfAction = (kind: ActionKind, def: ActionDef): string | undefined => {
  if (kind.editorOf === undefined) return undefined
  try {
    const editor = kind.editorOf(def)
    return editor !== null && isDaivePage(editor) ? editor : undefined
  } catch {
    return undefined
  }
}

const equalText = (a: Text, b: Text): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * The digest of `action`, which also says each variable it reads that is not as I approved it, and
 * each schema its inputs and outputs refer to that changed since it was last checked: a rule I let
 * start alone asks me again on a value a `git pull` changed or on another shape, and my yes holds
 * again once I approved the value, or once the schema is as it was. A value I saved changes no
 * digest.
 */
const digestNow = (action: Launchable, variables: ReadonlyArray<ProjectVariable>): string => {
  const changed = [
    ...variablesNamed(variables, action.variables ?? [])
      .filter((one) => !one.approved)
      .map((one) => one.digest),
    ...movedIn([...action.inputs, ...action.outputs].map((one) => one.type)),
  ]
  return changed.length === 0 ? action.digest : fingerprint([action.digest, ...changed])
}

const snapshotOfRegistry = (
  registry: Registry,
  events: ReadonlyArray<EventKind>,
  stores: ReadonlyArray<DeclaredStore>,
  schemas: ReadonlyArray<NamedSchema>,
  variables: ReadonlyArray<ProjectVariable>,
  tools: ReadonlyArray<RegisteredTool>,
): CatalogSnapshot => {
  const targetKinds = [...registry.targetKinds.values()].map((registered) =>
    kindInfoOf(registered, events),
  )
  // What kinds bring to others' actions ("Start"): first, so that they win over a `"*"`.
  const kindBindings = [...registry.targetKinds.values()].flatMap(({ whole, kind }) =>
    (kind.bindings ?? []).map((one) => ({ ...one, binding: { kind: whole, ...one.binding } })),
  )
  // The core's save-time checks, against the kinds of now.
  const context = { kinds: targetKinds, variables: variables.map((one) => one.name) }
  const launchableOfDef = (kind: ActionKind, def: ActionDef): Launchable => {
    const own = launchableOfAction(kind.kind, def)
    const editor = editorOfAction(kind, def)
    const added = kindBindings
      .filter((one) => one.action.kind === kind.kind && one.action.name === def.name)
      .map((one) => one.binding)
    const launchable: Launchable = {
      ...own,
      digest: digestNow(own, variables),
      ...(editor === undefined ? {} : { editor }),
      ...(added.length === 0 ? {} : { bindings: [...added, ...effectiveBindings(own)] }),
    }
    // What the kind said already (an agent checks its own checks too) is said once.
    const extra = launchableIssues(launchable, {
      ...context,
      withoutWorkspace: kind.withoutWorkspace === true,
    }).filter(
      (issue) =>
        !launchable.issues.some(
          (own) =>
            own.code === issue.code &&
            // A variable the project lacks: its kind said it where it is read.
            (own.at === issue.at ||
              (issue.at === "variables" && equalText(issueText(own), issueText(issue)))),
        ),
    )
    return extra.length === 0
      ? launchable
      : { ...launchable, issues: [...launchable.issues, ...extra] }
  }
  const actionKinds = [...registry.actionKinds.values()]
  return {
    targetKinds,
    actionKinds: actionKinds.map(
      ({ owner, kind }): ActionKindInfo => ({
        kind: kind.kind,
        plugin: owner,
        label: kind.label,
        ...(kind.plural === undefined ? {} : { plural: kind.plural }),
        ...(kind.resume === undefined ? {} : { resumes: true }),
        ...(kind.cancel === undefined ? {} : { cancels: true }),
        ...(kind.dryRuns === true ? { dryRuns: true } : {}),
        ...(kind.continue === undefined ? {} : { continues: true }),
        ...(kind.dryRunNotice === undefined ? {} : { dryRunNotice: kind.dryRunNotice }),
        ...(kind.opensPage === true ? { opensPage: true } : {}),
        ...(kind.alwaysOpensSession === true ? { alwaysOpensSession: true } : {}),
        ...(kind.subagent === undefined ? {} : { subagents: true }),
        ...(kind.withoutWorkspace === true ? { withoutWorkspace: true } : {}),
      }),
    ),
    operations: [...registry.operations.values()].map(({ owner, operation }) =>
      operationInfoOf(owner, operation),
    ),
    functions: [...registry.functions.values()].map(({ owner, operation }) =>
      operationInfoOf(owner, operation),
    ),
    stores,
    schemas,
    variables,
    events: events.filter((kind) => kind.owner === CUSTOM_OWNER),
    tools: sessionToolsOf(tools, [...registry.operations.keys()]),
    launchables: actionKinds.flatMap(({ kind, definitions }) =>
      definitions.map((def) => launchableOfDef(kind, def)),
    ),
    unlisted: actionKinds.flatMap(({ kind, unlisted }) =>
      unlisted.map((def) => launchableOfDef(kind, def)),
    ),
  }
}

/** The traits of `snapshot`'s stages now, each once, as its kind's stages say them. */
const traitsOf = (
  snapshot: TargetSnapshot,
  stages: ReadonlyArray<{ readonly id: string; readonly trait?: StageTrait }>,
): ReadonlyArray<StageTrait> => {
  const traits: Array<StageTrait> = []
  for (const id of snapshot.stages) {
    const trait = stages.find((stage) => stage.id === id)?.trait
    if (trait !== undefined && !traits.includes(trait)) traits.push(trait)
  }
  return traits
}

/** An end as `linkedOf` gives it: summarised from its publication, or by its ref alone. */
const linkedEndOf = (end: EndOfLink, registry: Registry): LinkedEnd => {
  const { link, other, held } = end
  const common = { relation: link.relation, certainty: link.certainty }
  if (held === undefined) {
    return {
      ...common,
      target: { ref: other, label: other.id, title: other.id, url: null, href: null, stages: [] },
      traits: [],
    }
  }
  const stages = registry.targetKinds.get(other.kind)?.kind.stages ?? []
  return { ...common, target: summaryOf(held), traits: traitsOf(held, stages) }
}

const sameEnds = (
  a: ReadonlyMap<string, ReadonlyArray<LinkedEnd>>,
  b: ReadonlyMap<string, ReadonlyArray<LinkedEnd>>,
) => JSON.stringify([...a]) === JSON.stringify([...b])

/** A kind of the store, its rows made entities: a row whose entity is not its own target is a bug. */
const entitiesOfRows = (
  owner: string,
  whole: string,
  kind: AnyTargetKind,
  entityOf: (row: Row) => unknown,
) => {
  const warned = new Set<string>()
  return (rows: ReadonlyArray<Row>) =>
    Effect.gen(function* () {
      const held: Array<unknown> = []
      for (const row of rows) {
        const entity = entityOf(row)
        if (entity === null) continue
        const id = kind.identify(entity).id
        if (id === String(row.id)) {
          held.push(entity)
          continue
        }
        // Its target would not be the row an event names: left out, said once.
        if (!warned.has(id)) {
          warned.add(id)
          yield* Effect.logWarning("A target of the store is not identified by its row's id").pipe(
            Effect.annotateLogs({ plugin: owner, kind: whole }),
          )
        }
      }
      return held
    })
}

/**
 * The catalog: the scoped registries of target kinds, action kinds, operations and functions, with
 * their name checks; snapshots of targets; lookups, lazy reads and parsing through each kind;
 * `related` sections from the link index; the session tools derived from operations.
 *
 * A plugin registers its target kinds, operations and functions by their local names; the catalog
 * names them `<plugin>.<name>` (the core's own by their local names), and everything it gives out
 * (refs, snapshots, the `CatalogSnapshot`) says the whole name. A kind "of the store" is published
 * by the catalog itself, from the rows `CatalogSources` gives of its plugin's store.
 */
export class Catalog extends Context.Service<
  Catalog,
  {
    /**
     * What the spaces follow now, by the whole name of a kind: each kind is told what it must keep
     * reading (`TargetKind.follow`), at once and when it registers later.
     */
    readonly follow: (asked: ReadonlyMap<string, Followed>) => Effect.Effect<void>
    readonly registerTargetKind: (
      owner: string,
      kind: AnyTargetKind,
    ) => Effect.Effect<void, never, Scope.Scope>
    readonly registerActionKind: (
      owner: string,
      kind: ActionKind,
    ) => Effect.Effect<void, never, Scope.Scope>
    readonly registerOperation: (
      owner: string,
      // biome-ignore lint/suspicious/noExplicitAny: operations on entities of any kind
      operation: OperationSpec<any>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** `registerOperation`'s checks, for what a run's body may call: it makes no session tool. */
    readonly registerFunction: (
      owner: string,
      // biome-ignore lint/suspicious/noExplicitAny: functions on entities of any kind
      fn: OperationSpec<any>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** `owner`'s targets of its kind `kind` (local name), replaced on every emission, until the scope closes. */
    readonly publish: (
      owner: string,
      kind: string,
      entities: Stream.Stream<ReadonlyArray<unknown>>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** Kinds, action kinds, operations, functions, stores, tools and launchables with their issues. */
    readonly snapshot: Stream.Stream<CatalogSnapshot>
    /** Built from the kind's own functions (`kind` whole); the only place target values are made. */
    readonly snapshotOf: (kind: string, entity: unknown) => Effect.Effect<TargetSnapshot>
    /** 15 s timeout each. */
    readonly lookup: (refs: ReadonlyArray<TargetRef>) => Effect.Effect<ReadonlyArray<TargetLookup>>
    /** One target, read again through its kind. */
    readonly resolve: (
      ref: TargetRef,
    ) => Effect.Effect<TargetSnapshot, TargetMissing | TargetUnreachable>
    /** A field of a target: a lazy one by its `read` (15 s), another from its snapshot. */
    readonly readField: (
      ref: TargetRef,
      field: string,
    ) => Effect.Effect<Value, FieldReadFailed | TargetMissing | TargetUnreachable>
    /** `lookup`, then again each time a published snapshot of these targets changes. */
    readonly watchTargets: (
      refs: ReadonlyArray<TargetRef>,
    ) => Stream.Stream<ReadonlyArray<TargetLookup>>
    /** A plan's reads: lazy fields. */
    readonly reads: (reads: ReadonlyArray<ReadRequest>) => Effect.Effect<ReadonlyArray<ReadResult>>
    /**
     * What every kind that parses makes of `text`. `kind`: what a type wants, a kind or the name of
     * a schema: the item whose key or whose exact label is `text` then answers when no kind reads it.
     */
    readonly parse: (text: string, kind?: string) => Effect.Effect<ReadonlyArray<TargetSummary>>
    /** What a relation to `kind` (a kind, the name of a schema, `*`) may point to, for `search`. */
    readonly relationItems: (
      kind: string,
      search: string,
    ) => Effect.Effect<ReadonlyArray<TargetSummary>>
    /** The items these relations point to, those held, at once and then each time one changes. */
    readonly watchRelations: (
      refs: ReadonlyArray<TargetRef>,
    ) => Stream.Stream<ReadonlyArray<RelationItem>>
    /** The links of a target, both directions. */
    readonly links: (ref: TargetRef) => Effect.Effect<ReadonlyArray<Link>>
    /**
     * The other ends of the links of every target of `kind` (whole), by its id: from the index and
     * the published targets alone, at once and again once the index is quiet for 300 ms.
     */
    readonly linkedOf: (
      kind: string,
    ) => Stream.Stream<ReadonlyMap<string, ReadonlyArray<LinkedEnd>>>
    /** The links of a target, both directions, each with its other end summarised. */
    readonly linked: (ref: TargetRef) => Effect.Effect<ReadonlyArray<LinkedTarget>>
    /** The targets of `kind` (whole) its plugin publishes now, in its order. */
    readonly publishedOf: (kind: string) => Effect.Effect<ReadonlyArray<TargetSnapshot>>
    /** Published targets linked `in` the workspace, one section per kind. */
    readonly related: (workspace: string) => Stream.Stream<ReadonlyArray<RelatedSection>>
    /** What each kind's plugin publishes now, snapshotted, by kind, at once and on every publication. */
    readonly published: Stream.Stream<ReadonlyMap<string, PublishedKind>>
    /** The action kind of `subject`, for the runs. */
    readonly kindOf: (subject: Subject) => Effect.Effect<ActionKind, Refused>
    /**
     * The definition `subject` its kind lists now, with its kind: what the sessions offer as a
     * subagent. `null`: no kind or no listed definition of that name.
     */
    readonly definitionOf: (
      subject: Subject,
    ) => Effect.Effect<{ readonly kind: ActionKind; readonly def: ActionDef } | null>
    /** After a run ended: each kind reads its targets again (`TargetKind.refresh`). */
    readonly refresh: (refs: ReadonlyArray<TargetRef>) => Effect.Effect<void>
  }
>()("@daive/core/server/catalog/Catalog") {
  static readonly layer = Layer.effect(
    Catalog,
    Effect.gen(function* () {
      const workspaces = yield* Workspaces
      const links = yield* Links
      const operations = yield* Operations
      const sessionTools = yield* ToolRegistry
      const sources = yield* CatalogSources
      const registry = yield* SubscriptionRef.make(EMPTY_REGISTRY)
      const publishedKinds = yield* SubscriptionRef.make<ReadonlyMap<string, PublishedKind>>(
        new Map(),
      )
      // The kinds of event declared now, as the app last gave them.
      const eventKinds = yield* SubscriptionRef.make<ReadonlyArray<EventKind>>([])
      yield* Effect.forkScoped(
        Stream.runForEach(sources.eventKinds, (kinds) => SubscriptionRef.set(eventKinds, kinds)),
      )

      // The stores declared now, likewise.
      const declaredStores = yield* SubscriptionRef.make<ReadonlyArray<DeclaredStore>>([])
      yield* Effect.forkScoped(
        Stream.runForEach(sources.stores, (stores) => SubscriptionRef.set(declaredStores, stores)),
      )

      /** What the spaces follow, by kind (`follow`). */
      const followed = yield* SubscriptionRef.make<ReadonlyMap<string, Followed>>(new Map())

      /**
       * Adds what `add` gives when `check` finds no problem, and takes it away when the scope
       * closes. A problem is a defect of the registering plugin: its load fails with the reason.
       */
      const register = (
        check: (current: Registry) => string | null,
        add: (current: Registry) => Registry,
        remove: (current: Registry) => Registry,
      ) =>
        Effect.acquireRelease(
          SubscriptionRef.modify(registry, (current) => {
            const problem = check(current)
            return problem === null ? [null, add(current)] : [problem, current]
          }).pipe(
            Effect.flatMap((problem) =>
              problem === null ? Effect.void : Effect.die(new Error(problem)),
            ),
          ),
          () => SubscriptionRef.update(registry, remove),
        )

      const targetKindOf = (kind: string) =>
        Effect.map(SubscriptionRef.get(registry), (current) => current.targetKinds.get(kind))

      const snapshotWith = (
        registered: RegisteredTarget,
        entity: unknown,
      ): Effect.Effect<TargetSnapshot> =>
        Effect.gen(function* () {
          const { kind } = registered
          const identity = kind.identify(entity)
          const branchRef = kind.branchRefOf?.(entity) ?? null
          return {
            ref: { kind: registered.whole, id: identity.id },
            label: identity.label,
            title: identity.title,
            url: identity.url,
            href: identity.href,
            stages: kind.stagesOf?.(entity) ?? [],
            ...(kind.viewsOf === undefined ? {} : { views: kind.viewsOf(entity) }),
            ...(kind.filtersOf === undefined ? {} : { filters: kind.filtersOf(entity) }),
            ...(kind.groups === undefined ? {} : { groups: kind.groups.of(entity) }),
            ...whoIn(kind.whoOf?.(entity)),
            name: identity.name,
            branch: kind.branchOf?.(entity) ?? null,
            ...(branchRef === null ? {} : { branchRef }),
            values: kind.values(entity),
            ...(kind.hints === undefined ? {} : { hints: kind.hints(entity) }),
            ...(kind.outside?.(entity) === true ? { outside: true } : {}),
            workspace: kind.workspaceFor(entity, yield* workspaces.list),
            readAt: yield* Clock.currentTimeMillis,
          }
        })

      /** The entity behind `ref`, read again by its kind (15 s), or why it cannot be. */
      const entityOf = (
        ref: TargetRef,
      ): Effect.Effect<
        { readonly registered: RegisteredTarget; readonly entity: unknown },
        TargetMissing | TargetUnreachable
      > =>
        Effect.gen(function* () {
          const registered = yield* targetKindOf(ref.kind)
          if (registered === undefined) {
            return yield* new TargetMissing({ ref, message: TargetsMessages.text("unknownKind") })
          }
          const resolved = yield* registered.kind
            .resolve(ref.id)
            .pipe(Effect.timeoutOption(READ_TIMEOUT))
          if (Option.isNone(resolved)) {
            return yield* new TargetUnreachable({ message: TargetsMessages.text("timedOut") })
          }
          return { registered, entity: resolved.value }
        })

      const lookupOne = (ref: TargetRef): Effect.Effect<TargetLookup> =>
        entityOf(ref).pipe(
          Effect.flatMap(({ registered, entity }) => snapshotWith(registered, entity)),
          Effect.match({
            onFailure: (error): TargetLookup => ({ _tag: "Gone", ref, reason: error.message }),
            onSuccess: (snapshot): TargetLookup => ({ _tag: "Found", snapshot }),
          }),
        )

      const readOne = (request: ReadRequest): Effect.Effect<ReadResult> =>
        Effect.gen(function* () {
          const key = readKeyOf(request)
          const found = yield* Effect.result(entityOf(request.target))
          if (found._tag === "Failure") {
            return { key, state: { _tag: "Failed", reason: found.failure.message } }
          }
          const { registered, entity } = found.success
          const read = registered.kind.fields[request.field]?.read
          if (read === undefined) {
            // Not a lazy field: what the kind's cheap values hold, `null` for a name it lacks.
            const value = registered.kind.values(entity)[request.field] ?? null
            return { key, state: { _tag: "Done", value } } satisfies ReadResult
          }
          const state = yield* read(entity).pipe(
            Effect.map((value): ReadState => ({ _tag: "Done", value })),
            Effect.catch((error) =>
              Effect.succeed<ReadState>({ _tag: "Failed", reason: error.message }),
            ),
            Effect.timeoutOption(READ_TIMEOUT),
          )
          return {
            key,
            state: Option.getOrElse(
              state,
              (): ReadState => ({ _tag: "Failed", reason: TargetsMessages.text("timedOut") }),
            ),
          }
        })

      /** The targets `text` names; `guessed`, among those the plugins hold already. */
      const parsed = (text: string, guessed: boolean) =>
        Effect.gen(function* () {
          const kinds = [...(yield* SubscriptionRef.get(registry)).targetKinds.values()]
          const refs = yield* Effect.forEach(
            kinds,
            ({ kind }) =>
              kind.parse === undefined
                ? Effect.succeed(null)
                : kind.parse(text, { guessed }).pipe(
                    Effect.timeoutOption(READ_TIMEOUT),
                    Effect.map(Option.getOrNull),
                    Effect.catch(() => Effect.succeed(null)),
                  ),
            { concurrency: "unbounded" },
          )
          const found = yield* Effect.forEach(
            refs.filter((ref): ref is TargetRef => ref !== null),
            lookupOne,
            { concurrency: "unbounded" },
          )
          return found.flatMap((it) => (it._tag === "Found" ? [summaryOf(it.snapshot)] : []))
        })

      // The schemas now, for the key and the label of what they shape.
      const schemasNow = yield* SubscriptionRef.make<ReadonlyArray<NamedSchema>>([])
      yield* Effect.forkScoped(
        Stream.runForEach(sources.schemas, (schemas) => SubscriptionRef.set(schemasNow, schemas)),
      )

      /**
       * The items a relation to `kind` may point to, from what is held alone: the targets of that
       * kind, those the schema of that name shapes, or the rows of a store.
       */
      const relationsOf = (kind: string): Stream.Stream<ReadonlyArray<RelationItem>> => {
        const targets = SubscriptionRef.changes(publishedKinds).pipe(
          Stream.map((held) =>
            [...held.values()].flatMap((one) =>
              kind === ANY_KIND || one.kind === kind ? [one] : [],
            ),
          ),
          // Another kind published: nothing of this one moved.
          Stream.changesWith(
            (a, b) => a.length === b.length && a.every((one, at) => one === b[at]),
          ),
          Stream.map((kinds) =>
            kinds.flatMap(({ info, targets }) => {
              const names = info.fields.filter((one) => !one.lazy).map((one) => one.name)
              return targets.map((target) => itemOfTarget(target, names))
            }),
          ),
        )
        if (kind === ANY_KIND) return targets
        const shaped = Stream.zipLatest(
          SubscriptionRef.changes(schemasNow).pipe(
            Stream.map((schemas) => schemas.find((one) => one.name === kind)),
            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          ),
          SubscriptionRef.changes(registry).pipe(
            Stream.map(({ targetKinds, publications }) =>
              [...targetKinds.values()].flatMap((registered) => {
                const held = publications.get(registered.whole)?.entities
                return registered.kind.shaped?.schema !== kind || held === undefined
                  ? []
                  : [{ registered, held }]
              }),
            ),
            Stream.changesWith(
              (a, b) =>
                a.length === b.length &&
                a.every(
                  (one, at) => one.registered === b[at]?.registered && one.held === b[at]?.held,
                ),
            ),
          ),
        ).pipe(
          Stream.mapEffect(([schema, kinds]) =>
            schema === undefined
              ? Effect.succeed<ReadonlyArray<RelationItem>>([])
              : Effect.forEach(
                  kinds.flatMap(({ registered, held }) =>
                    held.map((entity) => ({ registered, entity })),
                  ),
                  ({ registered, entity }) =>
                    Effect.map(snapshotWith(registered, entity), (snapshot) =>
                      itemOfSchema(schema, snapshot, registered.kind.shaped?.values(entity) ?? {}),
                    ),
                ),
          ),
        )
        const rows = SubscriptionRef.changes(declaredStores).pipe(
          Stream.map((stores) => rowsNamed(kind, stores)),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          Stream.switchMap(
            (found): Stream.Stream<ReadonlyArray<RelationItem>> =>
              found === null
                ? Stream.succeed([])
                : Stream.map(sources.rows(found.store.plugin, { kind: found.kind }), (held) =>
                    itemsOfRows(kind, found.store, held),
                  ),
          ),
        )
        return Stream.zipLatestAll(targets, shaped, rows).pipe(
          Stream.map((all) => uniqueItems(all.flat())),
        )
      }
      const relationsNow = (kind: string) =>
        Effect.map(
          Stream.runHead(relationsOf(kind)),
          Option.match({
            onNone: (): ReadonlyArray<TargetSummary> => [],
            onSome: (items) => items.map((one) => one.target),
          }),
        )

      const parse = Effect.fn("catalog.Catalog.parse")(function* (text: string, kind?: string) {
        const read = yield* parsed(text, false)
        if (kind === undefined || kind === ANY_KIND || read.some((one) => one.ref.kind === kind)) {
          return read
        }
        const named = namedItem(yield* relationsNow(kind), text)
        return named === null ? read : [named, ...read]
      })

      /**
       * The other end of a declared link named by reference: `parse`d once per text while it
       * finds a target. One that found none is tried again when a kind that parses registered
       * since, and then at most once an hour (`UNPARSED_RETRY`): the cost is one `parse` by every
       * kind per address nobody recognizes and per hour at most, which may be one read of a
       * source each (a forge's `parse` asks it for the id of what an address names).
       *
       * That of a guessed link reads no source, whoever wrote it: it finds what is held, and is
       * looked for again each time its publication is indexed.
       */
      const parsedEnds = new Map<string, ParsedEnd>()
      // How many kinds that parse have registered so far.
      let parsers = 0
      const retryAfter = Duration.toMillis(UNPARSED_RETRY)
      const endOf = (reference: string, certainty: LinkCertainty) =>
        Effect.gen(function* () {
          const known = parsedEnds.get(reference)
          if (known !== undefined && known.ref !== null) return known.ref
          const guessed = certainty === "guessed"
          const now = yield* Clock.currentTimeMillis
          if (known !== undefined && !guessed) {
            const noNewParser = known.parsers === parsers
            const retriedLately = known.retriedAt !== null && now - known.retriedAt < retryAfter
            if (noNewParser || retriedLately) return null
          }
          const counted = parsers
          const found = yield* parsed(reference, guessed)
          const [one] = found
          const ref = one !== undefined && found.length === 1 ? one.ref : null
          if (ref === null && guessed) return null
          if (ref === null) {
            yield* Effect.logDebug("A declared link names no single target; it is dropped").pipe(
              Effect.annotateLogs({ matches: found.length }),
            )
          }
          parsedEnds.set(reference, {
            ref,
            parsers: counted,
            retriedAt: known === undefined ? null : now,
          })
          return ref
        })

      /** The publications with a link by reference that parsed to nothing, by kind (whole). */
      const unparsedIn = new Set<string>()
      /** Those where it is the end of a guessed link: a target published since may be it. */
      const unheldIn = new Set<string>()

      /** What the link index reads of a publication: snapshots and declared links. */
      const publishedTargetsOf = (registered: RegisteredTarget, held: ReadonlyArray<unknown>) =>
        Effect.gen(function* () {
          let unparsed = false
          let unheld = false
          // Each reference once, several at once: each may be one read of a source, when it is
          // the end of a certain link.
          const references = new Map<string, LinkCertainty>()
          for (const entity of held) {
            for (const { to, certainty } of registered.kind.links?.(entity) ?? []) {
              if ("reference" in to && references.get(to.reference) !== "certain") {
                references.set(to.reference, certainty)
              }
            }
          }
          const ends = new Map(
            yield* Effect.forEach(
              references,
              ([reference, certainty]) =>
                Effect.map(endOf(reference, certainty), (ref) => [reference, ref] as const),
              { concurrency: PARSED_AT_ONCE },
            ),
          )
          const published = yield* Effect.forEach(held, (entity) =>
            Effect.gen(function* () {
              const snapshot = yield* snapshotWith(registered, entity)
              const declared: Array<DeclaredLink> = []
              for (const link of registered.kind.links?.(entity) ?? []) {
                if (!relationAllowed(registered.owner, link.relation)) {
                  yield* Effect.logWarning(
                    "A declared link is of a relation outside its plugin's namespace; it is dropped",
                  ).pipe(Effect.annotateLogs({ plugin: registered.owner, relation: link.relation }))
                  continue
                }
                const to = "ref" in link.to ? link.to.ref : (ends.get(link.to.reference) ?? null)
                if (to !== null) {
                  declared.push({ relation: link.relation, to, certainty: link.certainty })
                } else {
                  unparsed = true
                  if (link.certainty === "guessed") unheld = true
                }
              }
              return { snapshot, source: registered.owner, declared } satisfies PublishedTarget
            }),
          )
          if (unparsed) unparsedIn.add(registered.whole)
          else unparsedIn.delete(registered.whole)
          if (unheld) unheldIn.add(registered.whole)
          else unheldIn.delete(registered.whole)
          return published
        })

      /** One lock per publication: what it holds now is indexed by one fiber at a time. */
      const publishing = new Map<string, Semaphore.Semaphore>()

      /** Indexes what the publication of `whole` holds now: its snapshots and declared links. */
      const index = (whole: string) =>
        Effect.gen(function* () {
          const lock = publishing.get(whole)
          if (lock === undefined) return
          yield* lock.withPermits(1)(
            Effect.gen(function* () {
              const current = yield* SubscriptionRef.get(registry)
              const publication = current.publications.get(whole)
              const registered = current.targetKinds.get(whole)
              if (publication === undefined || registered === undefined) return
              const published = yield* publishedTargetsOf(registered, publication.entities)
              yield* links.putPublished(whole, published)
              const events = yield* SubscriptionRef.get(eventKinds)
              yield* SubscriptionRef.update(publishedKinds, (held) =>
                withEntry(held, whole, {
                  kind: whole,
                  owner: publication.owner,
                  info: kindInfoOf(registered, events),
                  targets: published.map((one) => one.snapshot),
                }),
              )
            }),
          )
        })

      const publishedIds = (whole: string) =>
        Effect.map(
          SubscriptionRef.get(publishedKinds),
          (held) => new Set((held.get(whole)?.targets ?? []).map(({ ref }) => ref.id)),
        )

      /** Indexes `whole`, then what holds a guess that one of its new targets may answer. */
      const indexNew = (whole: string) =>
        Effect.gen(function* () {
          const before = yield* publishedIds(whole)
          yield* index(whole)
          const after = yield* publishedIds(whole)
          if ([...after].every((id) => before.has(id))) return
          yield* Effect.forEach(
            [...unheldIn].filter((one) => one !== whole),
            index,
            { discard: true },
          )
        })

      /** Tells a kind what the spaces follow of it; its targets may link more after it. */
      const followIn = ({ kind, whole }: RegisteredTarget, asked: Followed) =>
        kind.follow === undefined ? Effect.void : Effect.andThen(kind.follow(asked), index(whole))

      const lookup = Effect.fn("catalog.Catalog.lookup")((refs: ReadonlyArray<TargetRef>) =>
        Effect.forEach(refs, lookupOne, { concurrency: "unbounded" }),
      )

      const publish = Effect.fn("catalog.Catalog.publish")(
        (owner: string, kind: string, entities: Stream.Stream<ReadonlyArray<unknown>>) =>
          Effect.gen(function* () {
            const whole = wholeName(owner, kind)
            yield* register(
              (current) =>
                publishProblem(
                  owner,
                  kind,
                  new Set(current.targetKinds.keys()),
                  new Set(current.publications.keys()),
                ),
              (current) => ({
                ...current,
                publications: withEntry(current.publications, whole, { owner, entities: [] }),
              }),
              (current) => ({
                ...current,
                publications: withoutEntry(current.publications, whole),
              }),
            )
            publishing.set(whole, Semaphore.makeUnsafe(1))
            yield* Effect.addFinalizer(() =>
              Effect.andThen(
                links.dropPublished(whole),
                SubscriptionRef.update(publishedKinds, (held) => withoutEntry(held, whole)),
              ).pipe(
                Effect.ensuring(
                  Effect.sync(() => {
                    publishing.delete(whole)
                    unparsedIn.delete(whole)
                    unheldIn.delete(whole)
                  }),
                ),
              ),
            )
            // Interrupted before the publication is removed: the scope's finalizers run in reverse.
            yield* Effect.forkScoped(
              Stream.runForEach(entities, (held) =>
                Effect.andThen(
                  SubscriptionRef.update(registry, (current) =>
                    current.publications.has(whole)
                      ? {
                          ...current,
                          publications: withEntry(current.publications, whole, {
                            owner,
                            entities: held,
                          }),
                        }
                      : current,
                  ),
                  indexNew(whole),
                ),
              ),
            )
          }),
      )

      /** The ends of the links of every target of `kind` now (`linkedOf`). */
      const linkedNow = (kind: string) =>
        Effect.gen(function* () {
          const ends = yield* links.endsOf(kind)
          const current = yield* SubscriptionRef.get(registry)
          const linked = new Map<string, ReadonlyArray<LinkedEnd>>()
          for (const [id, held] of ends) {
            linked.set(
              id,
              held.map((end) => linkedEndOf(end, current)),
            )
          }
          return linked as ReadonlyMap<string, ReadonlyArray<LinkedEnd>>
        })

      /** What a call of an operation or a function needs of the catalog. */
      const callDeps: OperationDeps = {
        parse,
        resolve: (ref) =>
          entityOf(ref).pipe(
            Effect.match({
              onFailure: () => ({ _tag: "Gone" }) as const,
              onSuccess: ({ registered, entity }) =>
                ({
                  _tag: "Found",
                  entity,
                  outside: registered.kind.outside?.(entity) === true,
                  label: registered.kind.identify(entity).label,
                }) as const,
            }),
          ),
      }

      /** Registers `spec` of `owner` among the operations or the functions; with its whole names. */
      const registerSpec = (owner: string, spec: AnyOperation, what: "operation" | "function") => {
        const among = what === "operation" ? "operations" : "functions"
        const whole: AnyOperation = {
          ...spec,
          id: wholeName(owner, spec.id),
          kind: wholeName(owner, spec.kind),
        }
        return register(
          (current) =>
            operationProblem(
              owner,
              spec,
              new Set(current[among].keys()),
              new Set(current.targetKinds.keys()),
              what,
            ),
          (current) => ({
            ...current,
            [among]: withEntry(current[among], whole.id, { owner, operation: whole }),
          }),
          (current) => ({ ...current, [among]: withoutEntry(current[among], whole.id) }),
        ).pipe(Effect.as(whole))
      }

      return Catalog.of({
        registerTargetKind: Effect.fn("catalog.Catalog.registerTargetKind")(function* (
          owner: string,
          kind: AnyTargetKind,
        ) {
          const whole = wholeName(owner, kind.kind)
          yield* register(
            (current) => targetKindProblem(owner, kind, new Set(current.targetKinds.keys())),
            (current) => ({
              ...current,
              targetKinds: withEntry(current.targetKinds, whole, {
                owner,
                whole,
                kind,
                added: [],
                filters: [],
                groups: [],
              }),
            }),
            (current) => ({
              ...current,
              targetKinds: withoutEntry(current.targetKinds, whole),
            }),
          )
          // What the person made on the kind, as its plugin streams it. Which targets are in it is
          // read again each time: a view that changed holds others, though no target moved.
          const follow = <A>(
            stream: Stream.Stream<A> | undefined,
            set: (registered: RegisteredTarget, made: A) => RegisteredTarget,
          ) =>
            stream === undefined
              ? Effect.void
              : // Interrupted before the kind is removed: the scope's finalizers run in reverse.
                Effect.forkScoped(
                  Stream.runForEach(stream, (made) =>
                    Effect.andThen(
                      SubscriptionRef.update(registry, (current) => {
                        const registered = current.targetKinds.get(whole)
                        return registered === undefined
                          ? current
                          : {
                              ...current,
                              targetKinds: withEntry(
                                current.targetKinds,
                                whole,
                                set(registered, made),
                              ),
                            }
                      }),
                      index(whole),
                    ),
                  ),
                )
          if (kind.mentions !== undefined) {
            yield* links.putMentioner({ kind: whole, source: owner, mentions: kind.mentions })
            yield* Effect.addFinalizer(() => links.dropMentioner(whole))
          }
          if (kind.parse !== undefined) {
            // The addresses nobody recognized may be its own: their publications are indexed again.
            parsers += 1
            yield* Effect.forkScoped(
              Effect.forEach([...unparsedIn], index, { concurrency: 2, discard: true }),
            )
          }
          yield* follow(kind.addedViews, (registered, added) => ({ ...registered, added }))
          yield* follow(kind.addedFilters, (registered, filters) => ({
            ...registered,
            filters: uniqueFilters(filters),
          }))
          yield* follow(kind.groups?.offered, (registered, groups) => ({ ...registered, groups }))
          // What the spaces follow of it already, then each time they change (`follow`).
          const asked = (yield* SubscriptionRef.get(followed)).get(whole)
          const registered = yield* targetKindOf(whole)
          if (asked !== undefined && registered !== undefined) {
            yield* Effect.forkScoped(followIn(registered, asked))
          }
          // A kind of the store: its targets are the rows of its query, published by the core.
          const store = kind.store
          if (store !== undefined) {
            const entities = entitiesOfRows(owner, whole, kind, store.entityOf)
            yield* publish(
              owner,
              kind.kind,
              Stream.mapEffect(sources.rows(owner, store.query), entities),
            )
          }
        }),

        registerActionKind: Effect.fn("catalog.Catalog.registerActionKind")(function* (
          owner: string,
          kind: ActionKind,
        ) {
          yield* register(
            (current) =>
              actionKindProblem(
                owner,
                kind.kind,
                new Map([...current.actionKinds].map(([name, held]) => [name, held.owner])),
              ),
            (current) => ({
              ...current,
              actionKinds: withEntry(current.actionKinds, kind.kind, {
                owner,
                kind,
                definitions: [],
                unlisted: [],
              }),
            }),
            (current) => ({
              ...current,
              actionKinds: withoutEntry(current.actionKinds, kind.kind),
            }),
          )
          const following = (
            given: Stream.Stream<ReadonlyArray<ActionDef>>,
            as: "definitions" | "unlisted",
          ) =>
            Stream.runForEach(given, (held) =>
              SubscriptionRef.update(registry, (current) => {
                const registered = current.actionKinds.get(kind.kind)
                return registered === undefined
                  ? current
                  : {
                      ...current,
                      actionKinds: withEntry(current.actionKinds, kind.kind, {
                        ...registered,
                        [as]: held,
                      }),
                    }
              }),
            )
          // Interrupted before the kind is removed: the scope's finalizers run in reverse.
          yield* Effect.forkScoped(following(kind.definitions, "definitions"))
          if (kind.unlisted !== undefined) {
            yield* Effect.forkScoped(following(kind.unlisted, "unlisted"))
          }
        }),

        registerOperation: Effect.fn("catalog.Catalog.registerOperation")(function* (
          owner: string,
          operation: AnyOperation,
        ) {
          // Its session tool lasts as long as it: the same scope.
          const whole = yield* registerSpec(owner, operation, "operation")
          yield* operations.derive(owner, whole, callDeps)
        }),

        registerFunction: Effect.fn("catalog.Catalog.registerFunction")(function* (
          owner: string,
          fn: AnyOperation,
        ) {
          const whole = yield* registerSpec(owner, fn, "function")
          yield* operations.offer(whole, callDeps)
        }),

        publish,

        snapshot: Stream.zipLatestAll(
          SubscriptionRef.changes(registry).pipe(
            // A publication changes the registry, not what the snapshot says.
            Stream.changesWith(
              (a, b) =>
                a.targetKinds === b.targetKinds &&
                a.actionKinds === b.actionKinds &&
                a.operations === b.operations &&
                a.functions === b.functions,
            ),
          ),
          SubscriptionRef.changes(eventKinds),
          SubscriptionRef.changes(declaredStores),
          sources.schemas,
          sources.variables,
          sessionTools.toolChanges,
        ).pipe(
          Stream.mapEffect(([current, events, stores, schemas, variables]) =>
            Effect.map(sessionTools.registered, (tools) =>
              snapshotOfRegistry(current, events, stores, schemas, variables, tools),
            ),
          ),
        ),

        snapshotOf: Effect.fn("catalog.Catalog.snapshotOf")((kind: string, entity: unknown) =>
          Effect.flatMap(targetKindOf(kind), (registered) =>
            registered === undefined
              ? Effect.die(new Error(`No target kind "${kind}" is registered.`))
              : snapshotWith(registered, entity),
          ),
        ),

        lookup,

        resolve: Effect.fn("catalog.Catalog.resolve")((ref: TargetRef) =>
          Effect.flatMap(entityOf(ref), ({ registered, entity }) =>
            snapshotWith(registered, entity),
          ),
        ),

        readField: Effect.fn("catalog.Catalog.readField")(function* (
          ref: TargetRef,
          field: string,
        ) {
          const { registered, entity } = yield* entityOf(ref)
          const read = registered.kind.fields[field]?.read
          if (read === undefined) {
            return fieldValueOf(yield* snapshotWith(registered, entity), field) ?? null
          }
          const value = yield* read(entity).pipe(Effect.timeoutOption(READ_TIMEOUT))
          if (Option.isNone(value)) {
            return yield* new FieldReadFailed({ message: TargetsMessages.text("timedOut") })
          }
          return value.value
        }),

        watchTargets: (refs) =>
          Stream.concat(Stream.succeed(undefined), links.changes).pipe(
            // What the plugins publish of these targets, but when they were read.
            Stream.mapEffect(() =>
              Effect.forEach(refs, (ref) =>
                Effect.map(links.published(ref), (snapshot) =>
                  snapshot === undefined ? null : { ...snapshot, readAt: 0 },
                ),
              ),
            ),
            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
            Stream.mapEffect(() => lookup(refs)),
          ),

        reads: Effect.fn("catalog.Catalog.reads")((reads: ReadonlyArray<ReadRequest>) =>
          Effect.forEach(reads, readOne, { concurrency: "unbounded" }),
        ),

        parse,

        relationItems: Effect.fn("catalog.Catalog.relationItems")(function* (
          kind: string,
          search: string,
        ) {
          const held = searched(yield* relationsNow(kind), search)
          // An address, or the reference of a target nobody holds yet: its kind reads it.
          const read =
            held.length > 0 || search.trim() === "" ? [] : yield* parsed(search.trim(), false)
          return [...held, ...read.filter(({ ref }) => kind === ANY_KIND || ref.kind === kind)]
        }),

        watchRelations: (refs) =>
          Stream.suspend(() => {
            const kinds = [...new Set(refs.map((ref) => ref.kind))]
            if (kinds.length === 0) return Stream.succeed([])
            const asked = new Set(refs.map(({ kind, id }) => `${kind} ${id}`))
            return Stream.zipLatestAll(...kinds.map(relationsOf)).pipe(
              Stream.map((all) =>
                all.flat().filter(({ target: { ref } }) => asked.has(`${ref.kind} ${ref.id}`)),
              ),
              Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
            )
          }),

        links: Effect.fn("catalog.Catalog.links")((ref: TargetRef) => links.of(ref)),

        linkedOf: (kind) =>
          Stream.concat(
            Stream.fromEffect(linkedNow(kind)),
            links.changes.pipe(
              Stream.debounce(LINKED_QUIET),
              Stream.mapEffect(() => linkedNow(kind)),
            ),
          ).pipe(Stream.changesWith(sameEnds)),

        linked: Effect.fn("catalog.Catalog.linked")((ref: TargetRef) =>
          Effect.gen(function* () {
            const found = yield* links.of(ref)
            return yield* Effect.forEach(
              found,
              (link) =>
                Effect.gen(function* () {
                  const end = otherEndOf(link, ref) ?? link.to
                  const held = yield* links.published(end)
                  if (held !== undefined) return { link, other: summaryOf(held) }
                  const [looked] = yield* lookup([end])
                  return {
                    link,
                    other:
                      looked?._tag === "Found"
                        ? summaryOf(looked.snapshot)
                        : {
                            ref: end,
                            label: end.id,
                            title: end.id,
                            url: null,
                            href: null,
                            stages: [],
                          },
                  }
                }),
              { concurrency: 4 },
            )
          }),
        ),

        publishedOf: Effect.fn("catalog.Catalog.publishedOf")((kind: string) =>
          links.publishedOfKind(kind),
        ),

        related: (workspace) =>
          Stream.zipLatest(links.publishedIn(workspace), SubscriptionRef.changes(registry)).pipe(
            Stream.map(([targets, current]): ReadonlyArray<RelatedSection> => {
              const kinds = [...new Set(targets.map((target) => target.ref.kind))]
              return kinds.flatMap((kind) => {
                const registered = current.targetKinds.get(kind)
                if (registered === undefined) return []
                return [
                  {
                    kind,
                    title: registered.kind.plural,
                    targets: targets.filter((target) => target.ref.kind === kind).map(summaryOf),
                  },
                ]
              })
            }),
            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          ),

        published: SubscriptionRef.changes(publishedKinds),

        kindOf: Effect.fn("catalog.Catalog.kindOf")((subject: Subject) =>
          Effect.flatMap(SubscriptionRef.get(registry), (current) => {
            const registered = current.actionKinds.get(subject.kind)
            return registered === undefined
              ? Effect.fail(new Refused({ message: LaunchMessages.text("unknownSubject") }))
              : Effect.succeed(registered.kind)
          }),
        ),

        definitionOf: Effect.fn("catalog.Catalog.definitionOf")((subject: Subject) =>
          Effect.map(SubscriptionRef.get(registry), (current) => {
            const registered = current.actionKinds.get(subject.kind)
            const def = registered?.definitions.find((one) => one.name === subject.name)
            return registered === undefined || def === undefined
              ? null
              : { kind: registered.kind, def }
          }),
        ),

        follow: Effect.fn("catalog.Catalog.follow")(function* (
          asked: ReadonlyMap<string, Followed>,
        ) {
          const before = yield* SubscriptionRef.getAndSet(followed, asked)
          const { targetKinds } = yield* SubscriptionRef.get(registry)
          yield* Effect.forEach(
            [...targetKinds],
            ([kind, registered]) => {
              const now = asked.get(kind) ?? FOLLOWS_NOTHING
              const was = before.get(kind) ?? FOLLOWS_NOTHING
              return JSON.stringify(now) === JSON.stringify(was)
                ? Effect.void
                : followIn(registered, now)
            },
            { concurrency: "unbounded", discard: true },
          )
        }),

        refresh: Effect.fn("catalog.Catalog.refresh")((refs: ReadonlyArray<TargetRef>) =>
          Effect.gen(function* () {
            const current = yield* SubscriptionRef.get(registry)
            const byKind = new Map<string, Array<string>>()
            for (const ref of refs) byKind.set(ref.kind, [...(byKind.get(ref.kind) ?? []), ref.id])
            yield* Effect.forEach(
              [...byKind],
              ([kind, ids]) => current.targetKinds.get(kind)?.kind.refresh?.(ids) ?? Effect.void,
              { concurrency: "unbounded", discard: true },
            )
          }),
        ),
      })
    }),
  )
}
