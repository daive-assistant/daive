/**
 * The shadow context: what the dry runs held at Daive's doors (`Grant.shadow`), and nothing else.
 * What reads rules and runs stays in `triggers` and `runs`: this context depends on the platform
 * alone, and `sessions` and `runs` hold through it.
 */
export { WouldDos } from "./application/WouldDos.ts"
export { type HeldWrite, mergedOf } from "./domain/wouldDos.ts"
