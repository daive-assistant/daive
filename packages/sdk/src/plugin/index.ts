/**
 * What a plugin is declared with, once, in a module every side of it imports
 * (`src/shared/plugin.ts`): `definePlugin(id, { rpcs, settings, store, events, notices, tools })` gives its handle, which the
 * server, the web, the sandbox and the tests take. Data and types only: it imports `effect`, the
 * contracts and the texts, nothing of a side.
 */
export * from "./events.ts"
export * from "./handle.ts"
export * from "./settings.ts"
export * from "./store.ts"
export * from "./tools.ts"
