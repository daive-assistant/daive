import { dirname, isAbsolute, join, normalize, sep } from "node:path"
import {
  Refused,
  SessionOrigin,
  SessionSpec,
  SessionsMessages,
  SettingsMessages,
} from "@daive/sdk/contracts"
import * as Sdk from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Option, Path, Schema, Scope, Stream } from "effect"
import { AppInfo, Home, PLUGINS_DATA_FOLDER, Redactor, scrubPatterns } from "../platform/index.ts"
import { type PluginDeclarations, PluginEnvFactory, type PluginIdentity } from "../plugins/index.ts"
import { ToolRegistry } from "../sessions/index.ts"
import { PluginSettingsStore, Secrets, SettingsChecks } from "../settings/index.ts"
import { Workspaces } from "../workspaces/index.ts"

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
 * The SDK's facets, each built per plugin from the core services and bound to the plugin's id:
 * what it knows of itself (`PluginContext`), its own versioned files (`PluginFiles`, files of the
 * home kept as the core keeps its own), the sessions (`Sessions`, `SessionTools`, `SessionRules`),
 * the workspaces, read only, its own settings and secrets (`PluginSettings`), the `Redactor`, and
 * the platform's `FileSystem` and `Path`. Several facets share a name with a core service
 * (`Workspaces`, `Redactor`) but are other tags with a narrower shape: the SDK's come as `Sdk.*`.
 */
export const PluginEnvLive = Layer.effect(
  PluginEnvFactory,
  Effect.gen(function* () {
    const home = yield* Home
    const info = yield* AppInfo
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const sessions = yield* Sdk.Sessions
    const registry = yield* ToolRegistry
    const workspaces = yield* Workspaces
    const settingsStore = yield* PluginSettingsStore
    const secrets = yield* Secrets
    const checks = yield* SettingsChecks
    const redactor = yield* Redactor

    /** What every plugin is given as it is. */
    const shared = Context.make(FileSystem.FileSystem, fs).pipe(
      Context.add(Path.Path, path),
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
      // of a session is the core's to set, never a plugin's.
      create: ({ run: _run, action: _action, ...spec }) =>
        sessions.create(
          new SessionSpec({
            ...spec,
            origin: new SessionOrigin({
              ...(spec.origin ?? { kind: "session" }),
              plugin: id,
            }),
          }),
        ),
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

    return PluginEnvFactory.of({
      declareWithoutServer: Effect.fn("app.PluginEnvFactory.declareWithoutServer")(function* (
        plugin: PluginIdentity,
        scope: Scope.Scope,
      ) {
        yield* settingsStore
          .declare(plugin.manifest.id, [], plugin.options)
          .pipe(Effect.provideService(Scope.Scope, scope))
      }),
      make: Effect.fn("app.PluginEnvFactory.make")(function* (
        plugin: PluginIdentity,
        scope: Scope.Scope,
        declarations: PluginDeclarations,
      ) {
        const { id } = plugin.manifest
        // Its tab, with what its project fixes: refused, the plugin is not loaded, and says why.
        yield* settingsStore
          .declare(id, declarations.settings, plugin.options)
          .pipe(Effect.provideService(Scope.Scope, scope))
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
          Context.add(Sdk.PluginContext, {
            manifest: plugin.manifest,
            directory: plugin.directory,
            dataDirectory,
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
        )
      }),
    })
  }),
)
