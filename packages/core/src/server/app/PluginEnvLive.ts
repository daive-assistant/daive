import { dirname, isAbsolute, join, normalize, sep } from "node:path"
import {
  type EntityRef,
  type EventDeclaration,
  eventKindOf,
  PluginsMessages,
  Refused,
  SessionOrigin,
  SessionSpec,
  SessionsMessages,
  SettingsMessages,
} from "@daive/sdk/contracts"
import * as Sdk from "@daive/sdk/server"
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Ref,
  Schema,
  Scope,
  Stream,
} from "effect"
import { HttpClient } from "effect/http"
import { ChildProcessSpawner } from "effect/process"
import { Catalog, catalogFacetOf, declaredActionKindsProblem } from "../catalog/index.ts"
import { EventKinds, Events } from "../events/index.ts"
import { NoticeKinds, NotificationCenter } from "../notifications/index.ts"
import { AppInfo, Home, PLUGINS_DATA_FOLDER, Redactor, scrubPatterns } from "../platform/index.ts"
import { type PluginDeclarations, PluginEnvFactory, type PluginIdentity } from "../plugins/index.ts"
import { RunBody, RunLog, Runs, runsFacetOf } from "../runs/index.ts"
import { ToolRegistry } from "../sessions/index.ts"
import { PluginSettingsStore, Preferences, Secrets, SettingsChecks } from "../settings/index.ts"
import { DataSources, isOwnWrite, Stores } from "../store/index.ts"
import { Rules, rulesFacetOf, TriggerEngine, triggersFacetOf } from "../triggers/index.ts"
import { Workspaces } from "../workspaces/index.ts"
import { heldRequests } from "./heldRequests.ts"

/**
 * A file `name` of a plugin's data folder, as the home names it (`data/<id>/<name>`). A name that
 * is absolute or climbs out of the folder is a bug of the plugin: it dies, which fails what asked.
 */
const homeNameOf = (id: string, name: string) => {
  const inside = normalize(name)
  return isAbsolute(inside) || inside === ".." || inside.startsWith(`..${sep}`) || inside === "."
    ? Effect.die(
        new Error(`The plugin ${id} asked for the file "${name}", outside its own data folder.`),
      )
    : Effect.succeed(join(PLUGINS_DATA_FOLDER, id, inside))
}

/**
 * The first event among `declarations` that is about a kind the plugin's store does not declare,
 * if one is: a bug of the plugin, which fails its load.
 */
const strayEntityOf = (
  declarations: PluginDeclarations,
): (EventDeclaration & { readonly entity: string }) | undefined => {
  const kinds = declarations.store?.kinds ?? {}
  return declarations.events.find(
    (event): event is EventDeclaration & { readonly entity: string } =>
      event.entity !== undefined && !Object.hasOwn(kinds, event.entity),
  )
}

/**
 * The SDK's facets, each built per plugin from the core services and bound to the plugin's id:
 * what it knows of itself (`PluginContext`), its own versioned files (`PluginFiles`, files of the
 * home kept as the core keeps its own), the sessions (`Sessions`, `SessionTools`, `SessionRules`),
 * the workspaces, read only, its own settings and secrets (`PluginSettings`), its own store
 * (`Store`), the events (`Events`, and `Journal` for those about a row of its store), what it
 * tells the person (`Notifications`), the catalog (`Catalog`: what it registers is its own, by its
 * local names; a target kind "of the store" is published by the catalog from its rows), the runs
 * (`Runs`, the same for every plugin, and `Triggers`, what it launches alone recorded under its
 * id), the `Redactor`, an `HttpClient` whose requests carry no trace header and that holds its
 * requests while a service asks to wait (`heldRequests`), the children's
 * environment (`ChildEnv`, isolated in the sandbox and the tests) with the platform's
 * `ChildProcessSpawner`, and the platform's `FileSystem` and `Path`. Several facets share a name
 * with a core service (`Workspaces`, `Redactor`, `Events`) but are other tags with a narrower
 * shape: the SDK's come as `Sdk.*`.
 *
 * What a plugin declares as data is put in place before its layer is built, until its scope
 * closes: its settings tab, its action kinds (the manifest's `actionKinds`, one owner each), its
 * notice kinds, its event kinds (named whole, `<id>.<name>`), then its store. Before anything, its folder for what the person writes with it (`authoredOf`): an
 * id that would be a folder the project keeps for itself fails its load.
 *
 * An event it records about a row of its store, while the read that changed that row is told
 * (`applied`), is marked as Daive's own (`scope.byDaive`) when the row changed by its own write
 * (`DataSourceHandle.writing`): the core marks it, whether it records through `Journal` or
 * `Events`.
 */
export const PluginEnvLive = Layer.effect(
  PluginEnvFactory,
  Effect.gen(function* () {
    const home = yield* Home
    const info = yield* AppInfo
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const childEnv = yield* Sdk.ChildEnv
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const sessions = yield* Sdk.Sessions
    const registry = yield* ToolRegistry
    const workspaces = yield* Workspaces
    const settingsStore = yield* PluginSettingsStore
    const secrets = yield* Secrets
    const checks = yield* SettingsChecks
    const redactor = yield* Redactor
    const noticeKinds = yield* NoticeKinds
    const center = yield* NotificationCenter
    const eventKinds = yield* EventKinds
    const events = yield* Events
    const stores = yield* Stores
    const dataSources = yield* DataSources
    const catalog = yield* Catalog
    const rules = yield* Rules
    const engine = yield* TriggerEngine
    const runsFacet = runsFacetOf(yield* Runs, yield* RunLog, engine.resumeFor)
    const preferences = yield* Preferences
    // A plugin's requests get a client span, and no trace header: what this machine traces is
    // not the outside service's business.
    const http = HttpClient.transformResponse(
      yield* HttpClient.HttpClient,
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
    )

    // The action kinds the loaded plugins declare in their manifests, by kind, with the plugin.
    const declaredKinds = yield* Ref.make<ReadonlyMap<string, string>>(new Map())
    /**
     * Holds the action kinds `plugin` declares until `scope` closes: a kind another plugin holds, or
     * a name that is none, is a defect of the plugin, which fails its load with why.
     */
    const claimActionKinds = (plugin: PluginIdentity, scope: Scope.Scope) => {
      const { id } = plugin.manifest
      const kinds = plugin.manifest.actionKinds ?? []
      const release = Ref.update(declaredKinds, (held) => {
        const next = new Map(held)
        for (const kind of kinds) if (next.get(kind) === id) next.delete(kind)
        return next
      })
      return Effect.gen(function* () {
        const problem = yield* Ref.modify(declaredKinds, (held) => {
          const found = declaredActionKindsProblem(id, kinds, held)
          if (found !== null) return [found, held] as const
          const next = new Map(held)
          for (const kind of kinds) next.set(kind, id)
          return [null, next] as const
        })
        if (problem !== null) return yield* Effect.die(new Error(problem))
        yield* Scope.addFinalizer(scope, release)
      })
    }

    /** What every plugin is given as it is. */
    const shared = Context.make(FileSystem.FileSystem, fs).pipe(
      Context.add(Path.Path, path),
      Context.add(HttpClient.HttpClient, http),
      Context.add(Sdk.ChildEnv, childEnv),
      Context.add(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Context.add(Sdk.Redactor, {
        scrub: (text) => Effect.map(redactor.scrub(text), scrubPatterns),
      }),
      Context.add(Sdk.Workspaces, {
        list: workspaces.list,
        changes: workspaces.changes,
        get: (id) => workspaces.get(id),
        git: (id) => workspaces.git(id),
      }),
    )

    const sessionsOf = (id: string): Sdk.Sessions["Service"] => ({
      ...sessions,
      // A session a plugin opens is its own: `origin.plugin` is its id, whatever it says. The run
      // of a session is the core's to set, never a plugin's. Opened from a run's body, it gets
      // the run's bounds, as one the body opens through `openSession`: a body cannot open one
      // in a mode, or a trust, the run may not have.
      create: ({ run: _run, action: _action, ...spec }) =>
        Effect.gen(function* () {
          const body = yield* RunBody
          const bounds = body === null ? null : yield* body.bounds(spec.permissionMode)
          return yield* sessions.create(
            new SessionSpec({
              ...spec,
              ...(bounds?.permissionMode === undefined
                ? {}
                : { permissionMode: bounds.permissionMode }),
              ...(bounds?.unattended === true ? { unattended: true } : {}),
              ...(bounds?.readOutside === true ? { readOutside: true } : {}),
              origin: new SessionOrigin({
                ...(spec.origin ?? { kind: "session" }),
                plugin: id,
              }),
            }),
          )
        }),
      // It moves only the sessions it opened: another's is as unknown to it as no session.
      relocate: (session, cwd, origin) =>
        Effect.flatMap(sessions.get(session), (found) =>
          found.origin?.plugin === id
            ? sessions.relocate(session, cwd, origin)
            : Effect.fail(
                new Refused({ message: SessionsMessages.text("unknown", { id: session }) }),
              ),
        ),
    })

    /** Its values as `PluginSettings.read` decodes them: defaults, then saved, then fixed. */
    const settingsOf = (id: string): Sdk.PluginSettings["Service"] => ({
      read: (schema) =>
        settingsStore.values(id).pipe(
          Effect.flatMap((values) => Schema.decodeUnknownEffect(schema)(values)),
          Effect.mapError(() => new Refused({ message: SettingsMessages.text("invalid") })),
        ),
      changes: settingsStore.changes.pipe(
        Stream.mapEffect(() => settingsStore.values(id)),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      ),
      // A name and when it last changed: what tells one key from the next, never the value.
      secretsChanges: secrets.changes.pipe(
        Stream.map((entries) =>
          entries
            .filter((entry) => entry.owner === id && entry.status.set)
            .map((entry) => `${entry.name}@${entry.status.updatedAt ?? 0}`)
            .sort(),
        ),
        Stream.changesWith((a, b) => a.join("\n") === b.join("\n")),
        Stream.map((names) => names.map((name) => name.slice(0, name.lastIndexOf("@")))),
      ),
      secret: (name) => Effect.map(secrets.get(id, name), Option.getOrNull),
      registerCheck: (check) => checks.register(id, check),
    })

    /**
     * The scope of an event the plugin `id` records about `entity`: Daive's own (`byDaive`) when
     * the read it tells now found that row changed by the plugin's own write (`writing`). The
     * core marks it, so that a plugin cannot forget to; outside a read's `applied`, nothing is.
     */
    const scopeOf = (id: string, entity: EntityRef | undefined) =>
      Effect.map(isOwnWrite(id, entity), (byDaive) =>
        byDaive ? ({ byDaive: true } as const) : undefined,
      )

    /** The events, as the plugin `id` records them: under its own id, never another's. */
    const eventsOf = (id: string): Sdk.Events["Service"] => ({
      dispatch: Effect.fn("app.Events.dispatch")(function* (event: Sdk.NewPluginEvent) {
        return yield* events.dispatch({
          name: event.name,
          data: event.data,
          source: { ...event.source, owner: id },
          trust: event.trust ?? "own",
          key: event.key,
          entity: event.entity,
          scope: yield* scopeOf(id, event.entity),
        })
      }),
      view: events.view,
      follow: events.follow,
      kinds: eventKinds.changes,
    })

    /** What happened to the rows of the store of `id`: events of its own, by their local names. */
    const journalOf = (id: string): Sdk.Journal["Service"] => ({
      append: Effect.fn("app.Journal.append")(function* (entry: Sdk.JournalEntry) {
        const name = `${id}.${entry.name}`
        return yield* events
          .dispatch({
            name,
            data: entry.data ?? {},
            source: { owner: id },
            trust: "own",
            key: entry.key,
            entity: entry.entity,
            scope: yield* scopeOf(id, entry.entity),
          })
          .pipe(
            Effect.map((dispatched) => !dispatched.duplicate),
            // A bug of the plugin: told in the log, by the refusal's sentence, never by the data.
            Effect.catchTag("Refused", (refused) =>
              Effect.logError("A journal entry was refused: nothing is recorded").pipe(
                Effect.annotateLogs({ event: name, refusal: JSON.stringify(refused.message) }),
                Effect.as(false),
              ),
            ),
          )
      }),
      of: Effect.fn("app.Journal.of")(function* (
        entity: Sdk.JournalEntry["entity"],
        options?: { readonly limit?: number },
      ) {
        return (yield* events.view({ entity, limit: options?.limit ?? 100 })).events
      }),
    })

    return PluginEnvFactory.of({
      declareWithoutServer: Effect.fn("app.PluginEnvFactory.declareWithoutServer")(function* (
        plugin: PluginIdentity,
        scope: Scope.Scope,
      ) {
        yield* settingsStore
          .declare(plugin.manifest.id, [], plugin.options)
          .pipe(Effect.provideService(Scope.Scope, scope))
        yield* claimActionKinds(plugin, scope)
      }),
      make: Effect.fn("app.PluginEnvFactory.make")(function* (
        plugin: PluginIdentity,
        scope: Scope.Scope,
        declarations: PluginDeclarations,
      ) {
        const { id } = plugin.manifest
        const untilUnloaded = Effect.provideService(Scope.Scope, scope)
        // First: an id that is a folder the project keeps for itself puts nothing in place.
        const authoredDirectory = yield* home
          .authoredOf(id)
          .pipe(
            Effect.mapError(
              () => new Refused({ message: PluginsMessages.text("authoredReserved", { id }) }),
            ),
          )
        // Its tab, with what its project fixes: refused, the plugin is not loaded, and says why.
        yield* settingsStore.declare(id, declarations.settings, plugin.options).pipe(untilUnloaded)
        yield* noticeKinds.declare(id, declarations.notices).pipe(untilUnloaded)
        const stray = strayEntityOf(declarations)
        if (stray !== undefined) {
          return yield* Effect.die(
            new Error(
              `The event "${stray.name}" of ${id} is about "${stray.entity}", which is not a kind of its store.`,
            ),
          )
        }
        yield* claimActionKinds(plugin, scope)
        yield* eventKinds
          .declare(
            id,
            declarations.events.map((declaration) => eventKindOf(id, declaration)),
          )
          .pipe(untilUnloaded)
        // Last: a store whose declaration changed is emptied, which a plugin that does not load
        // for another reason has no use for.
        if (declarations.store !== null) {
          yield* stores.declare(id, declarations.store).pipe(untilUnloaded)
        }
        const dataDirectory = yield* home.dataOf(id)
        const files = Sdk.PluginFiles.of({
          file: (name, spec) =>
            Effect.gen(function* () {
              const named = yield* homeNameOf(id, name)
              yield* home.folder(dirname(named))
              return yield* home.file(named, spec)
            }).pipe(
              Effect.catchTag("HomeFileTooNew", (tooNew) =>
                Effect.fail(
                  new Sdk.FileTooNew({
                    path: tooNew.path,
                    found: tooNew.found,
                    known: tooNew.known,
                  }),
                ),
              ),
              Effect.withSpan("app.PluginFiles.file", { attributes: { plugin: id } }),
            ),
          remove: Effect.fn("app.PluginFiles.remove")(function* (name: string) {
            yield* home.remove(yield* homeNameOf(id, name))
          }),
        })
        return shared.pipe(
          // A plugin's own door: one that is limited holds no other.
          Context.add(HttpClient.HttpClient, heldRequests(http)),
          Context.add(Sdk.PluginContext, {
            manifest: plugin.manifest,
            directory: plugin.directory,
            dataDirectory,
            authoredDirectory,
            mode: info.mode,
          }),
          Context.add(Sdk.PluginFiles, files),
          Context.add(Sdk.Sessions, sessionsOf(id)),
          Context.add(Sdk.SessionTools, {
            register: (tool) => registry.register(id, tool),
            names: registry.names,
          }),
          Context.add(Sdk.SessionRules, {
            register: (rules) => registry.registerRules(id, rules),
          }),
          Context.add(Sdk.PluginSettings, settingsOf(id)),
          Context.add(Sdk.Store, yield* dataSources.facetOf(id)),
          Context.add(Sdk.Events, eventsOf(id)),
          Context.add(Sdk.Journal, journalOf(id)),
          Context.add(Sdk.Notifications, {
            notify: (notification) => center.notify(id, notification),
          }),
          Context.add(Sdk.Catalog, catalogFacetOf(catalog, id, plugin.manifest.actionKinds ?? [])),
          Context.add(Sdk.Runs, runsFacet),
          Context.add(Sdk.Triggers, triggersFacetOf(engine, id)),
          Context.add(Sdk.Rules, rulesFacetOf(rules, preferences, id)),
        )
      }),
    })
  }),
)
