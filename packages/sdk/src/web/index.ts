/**
 * What a plugin's web side is written against (`@daive/sdk/web`): how it declares its pages and
 * its sidebar entries, the clients of its RPCs and of the core's, the atoms of what the core
 * follows live, and the routes. The building blocks of a page come from `@daive/sdk/ui`.
 */
export * from "./client.ts"
export * from "./core.ts"
export * from "./loadable.tsx"
export * from "./plugin.ts"
export * from "./router.tsx"
export * from "./watch.ts"
