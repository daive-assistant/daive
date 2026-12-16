## Notes for agents

Daive is a local web app around Claude Code. The core holds the platform and the plugin host; each feature is a plugin, listed in a project's `daive.config.ts`. A plugin listed there is active: there is no switch to turn one off.

### Layout

- `packages/sdk` (`@daive/sdk`): everything a plugin is written with, by entry. No `"."` export.
  - `/contracts`: every schema and RPC group shared by the server, the web and the plugins, one folder per context with its `messages.ts`. The one wire error is `Refused { message: Text, issues? }`.
  - `/i18n`: `Text` (`{key, params?} | {literal}`), catalogs (`defineMessages(ns, { en: {...} })`), `Formatters`; `/i18n/react`: `I18nProvider`, `useT`, `useText`, `TextView`. The product is English only; the catalog mechanism stays.
  - `/ui` and `/ui/content`: the shared components (theme tokens, primitives, forms, overlays, Markdown, Diff); `/theme.css`.
  - `/server`: `defineServerPlugin` and the facets a plugin's layer receives (`PluginContext`, `PluginFiles`, `Plugins`).
  - `/web`: `defineWebPlugin` (pages, navigation), `pluginClient`, the router helpers.
- `packages/core` (`@daive/core`): what a project is written with (`defineConfig`, `loadProject`), the server (`src/server/{platform,plugins,app}`, `main.ts`), the web shell (`src/web`), its build (`/vite`: `daiveVite`, `buildWeb`, `serveWeb`, `watchWeb`) and the `daive` command (`src/cli`: `dev`, `start`, `build`, `sandbox`), which starts the server as a process of its own. The shell has no Vite configuration of its own: its plugins come from the project, through `virtual:daive/plugins`.
- `packages/sandbox` (`@daive/sandbox`): `/main`, the sandbox entry (a temporary home, refused when it is the person's own folders, a project or a real Daive's state, marked so that the real entry refuses it; a clean stop), and `/testing` (`TestApp`, the real app on a temporary home). `daive sandbox` gives it its ports and writes where it listens in `<project>/.daive-sandbox.json`.
- `examples/hello`: the smallest project, with `plugins/hello` (one page, one call, a counter kept in a file of the plugin, one session tool `greet`, one setting `greeting` fixed by its `daive.config.ts`, and a sandbox entry with a cue, a scripted conversation and the seed `greeted`). It is the reference plugin.
- Sessions, workspaces and settings live in the core's server (`src/server/{sessions,workspaces,settings}`: `domain`, `ports`, `application`, `adapters`, `rpc`); their contracts are in the SDK. A session is Claude Code in a workspace or in a worktree Daive owns. The real Claude Code is one adapter, composed only by `RealAdapters`; the scripted one (`adapters/scripted`) is what the sandbox and `TestApp` run.
- Plugin settings: declared by `defineServerPlugin({ settings })`, read with `PluginSettings`; a value the project fixes in `daive.config.ts` (`[name, options]`) wins over the saved one and is read only on the web. Secrets live in the vault (`Secrets`), never in settings files.
- `test/architecture/` enforces the layering, the imports and the manifests.

### Rules

- **Effect is v4 (4.2), not v3.** Services are `Context.Service`; HTTP and RPC live in `effect/http` and `effect/rpc`. Confirm signatures in `node_modules/effect/dist/**/*.d.ts`, never from memory.
- **No build step on the server.** Node runs the TypeScript sources (type stripping): erasable syntax only (no enum, parameter property or namespace), `import type` for types, explicit `.ts` / `.tsx` extensions. TypeScript 7 only typechecks; Vite builds the web.
- **One version of what is shared**: the `catalog` of `pnpm-workspace.yaml`, depended on as `"catalog:"`.
- **The core knows no feature.** No plugin id or `/p/<id>` in `packages/`: a plugin registers what it brings under its own namespace. A missing hook becomes an extension point of the SDK, never an `if (plugin === …)`.
- **A plugin imports** `@daive/sdk/*`, `effect` and its own files; its server side also Node and its own npm dependencies; its web side `react`, `@effect/atom-react` and `lucide-react`; its tests `@daive/sandbox/testing`. Never `@daive/core` (`test/architecture/imports.rules.ts`).
- **The real entry is started, never imported.** Only `dev` and `start` reach `packages/core/src/server/main.ts`; `@daive/core/composition` is for `@daive/sandbox` alone.
- **Adding a core RPC**: declare it in its group in `packages/sdk/src/contracts/<context>/`, implement it in the server, which only hands over to a service, and cover it with `TestApp`. Name it `List…` only if it just reads; wrap a `Watch…` stream in `reconnecting` on the web.
- **Text, never sentences, from the server.** The server and the plugins send `Text`; every sentence is in a `messages.ts`, sentence case, first person in the UI. Dates, durations and numbers go through `Formatters`.
- **UI**: build with `@daive/sdk/ui` and the theme tokens only (no raw colors); every page has its loading, empty, error and not found states; a status is never told by color alone.
- **Traces**: every public method of a service is `Effect.fn("<context>.<Service>.<method>")` (a stream is not), and the service is built with `<Service>.of({ … })`.
- **What the core and the plugins store** is one JSON file per thing, with a schema that has a `version` (`PluginFiles` for a plugin).
- **Secrets** never reach `process.env`, a log, an event, a notification or an error. Every child process gets an env built by `ChildEnv`; only `Config.ts` and `ChildEnv.ts` read `process.env`, and the `daive` command (`packages/core/src/cli/launch.ts`), whose child is the server itself.
- **Never weaken `LocalOnly`** or bind the server beyond `127.0.0.1`.
- **Never try something on the person's own Daive.** To see the app, use `pnpm sandbox` (`daive sandbox` on `examples/hello`: a temporary home, ports of its own) and stop what you started by pid. Never run `daive dev` or `daive start` to try something.
- **Tests**: pure functions next to the code (`*.test.ts`); RPCs and plugins through `TestApp`; a plugin's sandbox entry (seed, cues, conversations) through `SandboxTestApp` and `sandboxClient`. No end-to-end tests.
- **Sandbox entries and seeds**: a plugin's `src/sandbox/index.ts` (exported as `./sandbox`) is `defineSandboxPlugin({ seed, cues, conversations })`; it seeds the base (`empty` or `ready`) and never learns a seed's name. A project's seeds are `fixtures/seeds/<name>/seed.yaml` (`version`, `base`, `cues`), with optional `files/` and `repos/`. A plugin's file that its server holds open is read once: seed it before the server opens it, or the seed is not seen.
- **Commits** follow commitizen: `type(scope): message`, in English. **Merging** keeps `main` linear: rebase, never a merge commit, never a squash.
- Verify a change with `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.
