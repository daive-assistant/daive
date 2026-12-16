/**
 * Sync status: how the plugins' data sources read, shown by the sidebar's mark (`SyncMark`), the
 * palette's note (`useFailingServices`) and Settings › Data sources (`routes.ts`); and the
 * presence the shell reports (`PresenceReporter`), which sets the pace of the reads.
 */
export { PresenceReporter } from "./components/PresenceReporter.tsx"
export { SyncMark } from "./components/SyncMark.tsx"
export { useFailingServices } from "./components/useFailingServices.ts"
export { failingSourcesAtom, sourcesAtom } from "./data/sources.ts"
export { SyncWebMessages } from "./messages.ts"
