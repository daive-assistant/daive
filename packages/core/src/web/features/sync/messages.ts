import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * What the sync status says, namespace `web.sync`: the sidebar's mark, the palette's note and
 * Settings › Data sources.
 */
export const SyncWebMessages = defineMessages("web.sync", {
  en: {
    // The sidebar's mark.
    markHowTo: "How Daive follows its plugins' services",
    markSynced: (p: { time: string }) => `Synced ${p.time}`,
    markLate: (p: { time: string }) => `Synced ${p.time}, late`,
    markNever: "Not synced yet",
    markNeverShort: "Never",
    markFailing: (p: { service: string; count: number }, f: Formatters) =>
      p.count > 1
        ? `${f.number(p.count)} services no longer answer`
        : `${p.service} no longer answers`,
    markSourceRead: (p: { label: string; time: string }) => `${p.label}: read ${p.time}`,
    markSourceNever: (p: { label: string }) => `${p.label}: not read yet`,
    markSourceReading: (p: { label: string }) => `${p.label}: reading`,
    markSourceLimited: (p: { label: string; state: string }) => `${p.label}: ${p.state}`,
    markSourceFailing: (p: { label: string; time: string }) =>
      `${p.label}: no longer answers since ${p.time}`,

    // Settings › Data sources.
    title: "Data sources",
    intro:
      "The services the plugins read, how each read went and when the next one comes. What they read is kept in a cache Daive can rebuild at any time.",
    readFailed: "The state of the data sources could not be read",
    empty: "No plugin reads a data source.",
    emptyHelp: "A plugin that follows a service shows its sources here.",
    seePlugins: "See the plugins",
    sourcesGroup: "Sources",
    sourcesList: (p: { plugin: string }) => `Data sources of ${p.plugin}`,
    readAll: "Read all now",
    read: (p: { time: string }) => `Read ${p.time}`,
    reading: "Reading",
    never: "Not read yet",
    failingSince: (p: { time: string }) => `Failing since ${p.time}`,
    lastRead: "Last read",
    lastSuccess: "Last good read",
    next: "Next",
    none: "never",
    rows: (p: { count: number }, f: Formatters) =>
      `${f.number(p.count)} ${f.plural(p.count, { one: "row", other: "rows" })}`,
    refresh: (p: { source: string }) => `Read ${p.source} now`,
    refreshFailed: "The read could not be asked for.",
    storesGroup: "What is kept",
    storesReadFailed: "What the stores hold could not be read",
    storesEmpty: "No plugin keeps anything yet.",
    storeSize: (p: { size: string }) => `${p.size} on disk`,
    storeKinds: (p: { plugin: string }) => `What ${p.plugin} keeps`,
    rebuild: "Rebuild",
    rebuildLabel: (p: { plugin: string }) => `Rebuild what ${p.plugin} keeps`,
    rebuildTitle: (p: { plugin: string }) => `Rebuild what ${p.plugin} keeps?`,
    rebuildBody:
      "Daive empties this cache and reads its sources again in full. Nothing is lost: what comes back tells nobody, no notification is sent.",
    rebuildFailed: "The cache could not be rebuilt.",
  },
})
