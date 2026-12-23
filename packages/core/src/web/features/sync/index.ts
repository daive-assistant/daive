/**
 * Sync status: how the plugins' data sources read, shown by the sidebar's menu (`useSyncLine`), the
 * palette's note (`useFailingServices`) and Settings › Data sources (`routes.ts`); and the
 * presence the shell reports (`PresenceReporter`), which sets the pace of the reads.
 */
export { PresenceReporter } from "./components/PresenceReporter.tsx"
export { useFailingServices } from "./components/useFailingServices.ts"
export { useSyncLine } from "./components/useSyncLine.ts"
export { failingSourcesAtom, sourcesAtom } from "./data/sources.ts"
export { SyncWebMessages } from "./messages.ts"
