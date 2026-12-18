/**
 * The limits Daive's speed is held to: the one list, read by `pnpm bench` (the server's) and by the
 * Devtools' tab "Speed" (the web's). The web's are measured on a built interface
 * (`daive sandbox --built`), never on a development one. The server's are starting points: the
 * measure of `main` replaces them.
 */
export const BUDGETS = {
  writing: { framesUnder17ms: 0.99, longestFrameMs: 50, finishedNodesRedrawn: 0 },
  /** 2 000 entries, built interface, its data already there. */
  opening: { openMs: 300 },
  server: {
    /** `WatchSession` of 2 000 entries, from the subscription to the last entry. */
    replayMs: 150,
    /** `append` (the entry's `at`) to the client, drafts left out. */
    entryPublishP95Ms: 20,
    /** `offer` (the draft's `at`) to the client: `DRAFT_EVERY_MS` + 20. */
    draftLagP95Ms: 120,
    /** 2 000 more entries. */
    heapGrowthMb: 10,
  },
  /** `receiptsOf` on 2 000 entries (spec 18 adds its measure to the bench). */
  receipts: { receiptsOfMs: 5 },
} as const
