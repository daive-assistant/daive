import { dirname, isAbsolute, join, normalize, sep } from "node:path"
import {
  type EntityRef,
  type EventData,
  entityRefOf,
  eventKindOf,
  NewNotification,
  NotificationsMessages,
  type PluginRead,
  PluginsMessages,
  Refused,
  SessionsMessages,
} from "@daive/sdk/contracts"
import { type EntityEventRef, type EventRef, valuesOf } from "@daive/sdk/plugin"
import * as Sdk from "@daive/sdk/server"
import {
  Context,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Path,
  Ref,
  Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import { HttpClient } from "effect/http"
import { ChildProcessSpawner } from "effect/process"
import { Socket } from "effect/socket"
import {
  Catalog,
  catalogFacetOf,
  declaredActionKindsProblem,
  parametersOfInputs,
} from "../catalog/index.ts"
import { CraftRegistry } from "../dave/index.ts"
import { EventKinds, Events } from "../events/index.ts"
import { NoticeKinds, NotificationCenter } from "../notifications/index.ts"
import { PermissionRegistry } from "../permissions/index.ts"
import {
  AppInfo,
  claudeFolderOf,
  Home,
  LoopbackGates,
  PLUGINS_DATA_FOLDER,
  Redactor,
  ServedProcesses,
  scrubPatterns,
} from "../platform/index.ts"
import { type PluginDeclarations, PluginEnvFactory, type PluginIdentity } from "../plugins/index.ts"
import {
  englishReader,
  RunBody,
  RunLog,
  RunStore,
  Runs,
  runsFacetOf,
  ToolLaunches,
} from "../runs/index.ts"
import { brokered, Keeper, secretStatusOf, secretsStampOf } from "../secrets/index.ts"
import { HeldSessions, ToolRegistry } from "../sessions/index.ts"
import { PluginSettingsStore, Preferences, SettingsChecks } from "../settings/index.ts"
import { Channels, DataSources, fingerprintTextOf, isOwnWrite, Stores } from "../store/index.ts"
import { Rules, rulesFacetOf, TriggerEngine, triggersFacetOf } from "../triggers/index.ts"
import { Workspaces } from "../workspaces/index.ts"
import { heldRequests } from "./heldRequests.ts"
import { pluginSessionsOf } from "./pluginSessions.ts"
import { pluginSockets } from "./pluginSockets.ts"
import { sessionEditsOf } from "./sessionEdits.ts"
import { sessionSkillsOf } from "./sessionSkills.ts"
import { sessionTextsOf } from "./sessionTexts.ts"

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
 * or has a field that holds the id of one, if one is: a bug of the plugin, which fails its load.
 */
const strayEntityOf = (
  declarations: PluginDeclarations,
): { readonly name: string; readonly entity: string } | undefined => {
  const kinds = declarations.store?.kinds ?? {}
  return declarations.events
    .flatMap(({ name, entity, ids = {} }) =>
      [...(entity === undefined ? [] : [entity]), ...Object.values(ids)].map((one) => ({
        name,
        entity: one,
      })),
    )
    .find(({ entity }) => !Object.hasOwn(kinds, entity))
}

/**
 * The SDK's facets, each built per plugin from the core services and bound to the plugin's id:
 * what it knows of itself (`PluginContext`), its own versioned files (`PluginFiles`, files of the
 * home kept as the core keeps its own), the sessions (`Sessions`, `SessionTools`, `SessionRules`),
 * the code Claude writes in them and what is said in them, each for a plugin whose manifest declares
 * it (`SessionEdits` and `SessionTexts`, built on the core's sessions, never on the plugin's facade),
 * the skills it gives them (`SessionSkills`, a folder of its own files), the workspaces, read only, its own settings and secrets (`PluginSettings`), its own store
 * (`Store`), the events (`Events`, and `Journal` for those about a row of its store), what it
 * tells the person (`Notifications`), the catalog (`Catalog`: what it registers is its own, by its
 * local names; a target kind "of the store" is published by the catalog from its rows), the runs
 * (`Runs`, the same for every plugin, and `Triggers`, what it launches alone recorded under its
 * id), the `Redactor`, an `HttpClient` whose requests carry no trace header and that holds its
 * requests while a service asks to wait (`heldRequests`), what opens the connection of a channel
 * (`WebSocketConstructor`, `pluginSockets`), the children's
 * environment (`ChildEnv`, isolated in the sandbox and the tests) with the platform's
 * `ChildProcessSpawner`, its doors on `127.0.0.1` (`LoopbackGate`, closed with its scope), its long
 * processes (`ServedProcess`, stopped with its scope), and the platform's `FileSystem` and `Path`. Several facets share a name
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
    const sessions = yield* HeldSessions
    const runStore = yield* RunStore
    const registry = yield* ToolRegistry
    const crafts = yield* CraftRegistry
    const permissions = yield* PermissionRegistry
    const workspaces = yield* Workspaces
    const settingsStore = yield* PluginSettingsStore
    const keeper = yield* Keeper
    const checks = yield* SettingsChecks
    const redactor = yield* Redactor
    const gates = yield* LoopbackGates
    const processes = yield* ServedProcesses
    const noticeKinds = yield* NoticeKinds
    const center = yield* NotificationCenter
    const eventKinds = yield* EventKinds
    const events = yield* Events
    const stores = yield* Stores
    const dataSources = yield* DataSources
    const channels = yield* Channels
    const catalog = yield* Catalog
    const rules = yield* Rules
    const engine = yield* TriggerEngine
    const runsFacet = runsFacetOf(yield* Runs, yield* RunLog, engine.resumeFor)
    const preferences = yield* Preferences
    const english = englishReader()
    const toolLaunches = yield* ToolLaunches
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

    const sockets = pluginSockets(yield* Socket.WebSocketConstructor, info.mode)

    /** `text` without the vault's values nor a secret's known shapes. */
    const scrub = (text: string) => Effect.map(redactor.scrub(text), scrubPatterns)

    /** What the plugin `id` reads of the sessions, as far as its manifest declares it (`reads`). */
    const readsOf = (id: string, reads: ReadonlyArray<PluginRead>) =>
      Context.make(Sdk.SessionEdits, sessionEditsOf(id, reads, { held: sessions, scrub })).pipe(
        Context.add(Sdk.SessionTexts, sessionTextsOf(id, reads, { held: sessions, scrub })),
      )

    /** What every plugin is given as it is. */
    const shared = Context.make(FileSystem.FileSystem, fs).pipe(
      Context.add(Path.Path, path),
      Context.add(HttpClient.HttpClient, http),
      Context.add(Socket.WebSocketConstructor, sockets),
      Context.add(Sdk.ChildEnv, childEnv),
      Context.add(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Context.add(Sdk.Redactor, { scrub }),
      Context.add(Sdk.Workspaces, {
        list: workspaces.list,
        changes: workspaces.changes,
        get: (id) => workspaces.get(id),
        git: (id) => workspaces.git(id),
      }),
    )

    /** Its values as `PluginSettings.read` reads them: defaults, then saved, then fixed. */
    const settingsOf = (id: string): Sdk.PluginSettings["Service"] => ({
      read: (settings) =>
        Effect.map(settingsStore.values(id), (values) => valuesOf(settings, values)),
      changes: settingsStore.changes.pipe(
        Stream.mapEffect(() => settingsStore.values(id)),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      ),
      secretsChanges: keeper.changes.pipe(
        Stream.map((state) => ({
          names: state.secrets.filter(({ owner }) => owner === id).map(({ name }) => name),
          stamp: secretsStampOf(state, id),
        })),
        Stream.changesWith((a, b) => a.stamp === b.stamp),
        Stream.map(({ names }) => names),
      ),
      secret: ({ name }) =>
        Effect.map(keeper.state, (state) =>
          secretStatusOf(state, id, name).state === "unset"
            ? null
            : { _tag: "SecretHandle", name, placeholder: `{{${name}}}` },
        ),
      registerCheck: (check) => checks.register(id, check),
    })

    /**
     * The scope of an event the plugin `id` records about `entity`: Daive's own (`byDaive`) when
     * the read it tells now found that row changed by the plugin's own write (`writing`); a dry
     * run's (`shadow`) when the body of one records it (`RunBody`), so that no rule fires on it.
     * The core marks it, so that a plugin cannot forget to.
     */
    const scopeOf = (id: string, entity: EntityRef | undefined) =>
      Effect.gen(function* () {
        const byDaive = yield* isOwnWrite(id, entity)
        const shadow = (yield* RunBody)?.shadow === true
        return byDaive || shadow
          ? {
              ...(byDaive ? { byDaive: true as const } : {}),
              ...(shadow ? { shadow: true as const } : {}),
            }
          : undefined
      })

    /** The events, as the plugin `id` records them: under its own id, never another's. */
    const eventsOf = (id: string): Sdk.Events["Service"] => ({
      dispatch: Effect.fn("app.Events.dispatch")(function* <D>(
        event: EventRef<D>,
        entry: Sdk.NewPluginEvent<D>,
      ) {
        return yield* events.dispatch({
          name: event.name,
          data: entry.data as EventData,
          source: { ...entry.source, owner: id },
          trust: entry.trust ?? "own",
          key: entry.key,
          entity: entry.entity,
          scope: yield* scopeOf(id, entry.entity),
        })
      }),
      view: events.view,
      follow: events.follow,
      kinds: eventKinds.changes,
    })

    /** What happened to the rows of the store of `id`: events of its own, about one row each. */
    const journalOf = (id: string): Sdk.Journal["Service"] => ({
      append: Effect.fn("app.Journal.append")(function* <D>(
        event: EntityEventRef<D>,
        entry: Sdk.JournalEntry<D>,
      ) {
        const entity = entityRefOf(event.plugin, event.entity, entry.id)
        return yield* events
          .dispatch({
            name: event.name,
            data: entry.data as EventData,
            source: { owner: id },
            trust: "own",
            key: entry.key,
            entity,
            scope: yield* scopeOf(id, entity),
          })
          .pipe(
            Effect.map((dispatched) => !dispatched.duplicate),
            // A bug of the plugin: told in the log, by the refusal's sentence, never by the data.
            Effect.catchTag("Refused", (refused) =>
              Effect.logError("A journal entry was refused: nothing is recorded").pipe(
                Effect.annotateLogs({
                  event: event.name,
                  refusal: JSON.stringify(refused.message),
                }),
                Effect.as(false),
              ),
            ),
          )
      }),
      of: Effect.fn("app.Journal.of")(function* (
        entity: EntityRef,
        options?: { readonly limit?: number },
      ) {
        return yield* events.about(entity, options?.limit ?? 100)
      }),
    })

    /**
     * What the plugin `id` tells: the kind of an event's notice or of a notice told apart, and the
     * row an event is about. An event of another, or one that declares no notice, is refused as a
     * kind it does not declare.
     */
    const notificationsOf = (id: string): Sdk.Notifications["Service"] => ({
      notify: Effect.fn("app.Notifications.notify")(function* (
        about: Parameters<Sdk.Notifications["Service"]["notify"]>[0],
        notification: Sdk.NoticeEntry,
      ) {
        const { id: row, ...rest } = notification
        const kind = about._tag === "NoticeRef" ? about.kind : about.notice
        if (about.plugin !== id || kind === undefined) {
          return yield* new Refused({
            message: NotificationsMessages.text("undeclaredKind", {
              source: id,
              kind: about._tag === "NoticeRef" ? about.kind : about.name,
            }),
          })
        }
        const entity =
          row !== undefined && about._tag === "EventRef" && about.entity !== undefined
            ? entityRefOf(about.plugin, about.entity, row)
            : undefined
        return yield* center.notify(
          id,
          new NewNotification({ ...rest, kind, ...(entity === undefined ? {} : { entity }) }),
        )
      }),
    })

    /**
     * `behaviour`, of the tool `tool` of `plugin`, its handler able to launch an action for the
     * session that calls (`SessionCall.launch`): one of a kind this plugin, or one its manifest
     * depends on or uses, declares. A tool never launches the core's `session` kind, nor what the
     * plugin has no business with.
     */
    const launching = <A>(
      plugin: PluginIdentity,
      tool: string,
      behaviour: Sdk.ToolBehaviour<A>,
    ): Sdk.ToolBehaviour<A> => {
      const { id, dependencies = [], uses = [] } = plugin.manifest
      return {
        ...behaviour,
        handler: (args, call) =>
          behaviour.handler(args, {
            ...call,
            launch: (launch) =>
              Effect.gen(function* () {
                const { kind } = launch.subject
                const owner = (yield* Ref.get(declaredKinds)).get(kind)
                if (owner === undefined || ![id, ...dependencies, ...uses].includes(owner)) {
                  return yield* Effect.fail({
                    message: `${id} may not launch an action of the kind "${kind}": it is not of a plugin it depends on.`,
                  })
                }
                return yield* toolLaunches.launch(call, `${id}.${tool}`, launch)
              }),
          }),
      }
    }

    return PluginEnvFactory.of({
      storeFingerprintOf: (store) => (store === null ? null : fingerprintTextOf(store)),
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
        // The files it opened are forgotten when it is unloaded, left on disk: a version that
        // follows opens them again with its own spec.
        const opened = new Set<string>()
        yield* Scope.addFinalizer(
          scope,
          Effect.suspend(() => Effect.forEach(opened, (name) => home.forget(name))),
        )
        const files = Sdk.PluginFiles.of({
          file: (name, spec) =>
            Effect.gen(function* () {
              const named = yield* homeNameOf(id, name)
              yield* home.folder(dirname(named))
              opened.add(named)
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
        /**
         * A door of the plugin's (`LoopbackGate`): closed with the scope it is opened in, or with
         * the plugin's own when that closes first (its reload, the server's stop).
         */
        const gate = Sdk.LoopbackGate.of({
          open: Effect.fn("app.LoopbackGate.open")(function* (options: Sdk.LoopbackGateOptions) {
            const caller = yield* Effect.scope
            const own = yield* Scope.fork(scope)
            yield* Scope.addFinalizer(caller, Scope.close(own, Exit.void))
            return yield* gates.open(options).pipe(
              Scope.provide(own),
              Effect.onError(() => Scope.close(own, Exit.void)),
              Effect.annotateSpans({ plugin: id }),
            )
          }),
        })
        /**
         * A long process of the plugin's (`ServedProcess`): stopped with the scope it is started
         * in, or with the plugin's own when that closes first (its reload, the server's stop).
         */
        const served = Sdk.ServedProcess.of({
          start: Effect.fn("app.ServedProcess.start")(function* (
            options: Sdk.ServedProcessOptions,
          ) {
            const caller = yield* Effect.scope
            const own = yield* Scope.fork(scope)
            yield* Scope.addFinalizer(caller, Scope.close(own, Exit.void))
            return yield* processes.start(id, options).pipe(
              Scope.provide(own),
              Effect.onError(() => Scope.close(own, Exit.void)),
              Effect.annotateSpans({ plugin: id }),
            )
          }),
        })
        const settings = settingsOf(id)
        /** Its token or its address may be another: its channels open again. */
        const reconfigured = Stream.merge(
          Stream.drop(settings.changes, 1),
          Stream.drop(settings.secretsChanges, 1),
        )
        return shared.pipe(
          // A plugin's own door: one that is limited holds no other.
          Context.add(
            HttpClient.HttpClient,
            heldRequests(
              brokered(http, keeper, id),
              Effect.map(keeper.state, (state) => secretsStampOf(state, id)),
            ),
          ),
          Context.add(Sdk.PluginContext, {
            manifest: plugin.manifest,
            directory: plugin.directory,
            dataDirectory,
            authoredDirectory,
            claudeDirectory: claudeFolderOf(childEnv.forClaudeCode),
            mode: info.mode,
          }),
          Context.add(Sdk.PluginFiles, files),
          Context.add(Sdk.LoopbackGate, gate),
          Context.add(Sdk.ServedProcess, served),
          Context.add(
            Sdk.Sessions,
            pluginSessionsOf(id, {
              held: sessions,
              runOf: (run) =>
                Effect.map(SubscriptionRef.get(runStore.runs), (runs) => runs.get(run)),
              ownerOfKind: (kind) => Effect.map(Ref.get(declaredKinds), (held) => held.get(kind)),
              mine: Effect.map(preferences.get, (now) => now.sessions.permissionMode),
            }),
          ),
          Context.merge(readsOf(id, plugin.manifest.reads ?? [])),
          Context.add(
            Sdk.SessionSkills,
            sessionSkillsOf(id, { directory: plugin.directory, fs, path, registry }),
          ),
          Context.add(Sdk.SessionTools, {
            register: (tool, behaviour) =>
              tool.plugin === id
                ? registry.register(
                    id,
                    Sdk.sessionToolOf(tool, launching(plugin, tool.name, behaviour)),
                  )
                : Effect.die(
                    new Error(
                      `${id} registers the tool "${tool.name}" of ${tool.plugin}: a plugin registers the tools of its own handle.`,
                    ),
                  ),
            registerMade: (made, behaviour) => {
              const names = made.inputs.map((input) => input.name)
              const twice = names.find((name, i) => names.indexOf(name) !== i)
              return twice !== undefined
                ? Effect.fail(
                    new Refused({
                      message: SessionsMessages.text("toolInputTwice", { name: twice }),
                    }),
                  )
                : registry.registerMade(
                    id,
                    {
                      ...launching(plugin, made.name, behaviour),
                      name: made.name,
                      description: made.description,
                      parameters: parametersOfInputs(made.inputs, english.englishOf),
                    },
                    declarations.tools,
                  )
            },
            names: registry.names,
          }),
          Context.merge(
            Context.make(Sdk.Crafts, { register: (craft) => crafts.register(id, craft) }).pipe(
              Context.add(Sdk.Permissions, { register: (book) => permissions.register(id, book) }),
            ),
          ),
          Context.add(Sdk.SessionRules, {
            register: (rules) => registry.registerRules(id, rules),
            redirect: (rule) => registry.registerRedirect(id, rule),
          }),
          Context.add(Sdk.PluginSettings, settings),
          Context.add(Sdk.Store, {
            ...(yield* dataSources.facetOf(id)),
            channel: (name, reader) => channels.channel(id, name, reader, reconfigured),
          }),
          Context.add(Sdk.Events, eventsOf(id)),
          Context.add(Sdk.Journal, journalOf(id)),
          Context.add(Sdk.Notifications, notificationsOf(id)),
          Context.add(Sdk.Catalog, catalogFacetOf(catalog, id, plugin.manifest.actionKinds ?? [])),
          Context.add(Sdk.Runs, runsFacet),
          Context.add(Sdk.Triggers, triggersFacetOf(engine, id)),
          Context.add(Sdk.Rules, rulesFacetOf(rules, engine, preferences, id)),
        )
      }),
    })
  }),
)
