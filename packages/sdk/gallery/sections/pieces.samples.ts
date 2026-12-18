/**
 * Sample data of the shared pieces: content written by someone else (Claude's answer), so it is
 * not translated.
 */

/** An answer Claude writes, with what is hard to cut while it is written. */
export const WRITING_ANSWER = `The test fails because two rounds share one clock.

\`\`\`sh
pnpm vitest run test/invoice.test.ts
\`\`\`

I give each round **its own clock**, set from the invoice date, so the order no longer matters.
See [the clock's notes][clock] for why a shared one drifts.

- \`rounds.ts\` builds the clocks
- \`invoice.ts\` hands each round its own

  The second file only passes it along.

| File | Lines |
| --- | --- |
| rounds.ts | 12 |
| invoice.ts | 3 |

> [!tip]
> Run the test twice: it no longer depends on the order.

\`\`\`ts
export const clockOf = (invoice: Invoice) => new Clock(invoice.date)
\`\`\`

The change is in two files, and the test passes ten times in a row.

[clock]: https://example.org/clocks
`

/** How many characters arrive at a time, and how often (ms): about Claude's pace. */
export const WRITING_STEP = 6
export const WRITING_EVERY_MS = 40

/** The hour the samples of work are read at: fixed, so that every duration is the same. */
export const WORK_NOW = Date.UTC(2026, 11, 18, 14, 30)

/** Rows of work of each kind and state, written by someone else: their titles are not translated. */
export const WORK_ROWS = [
  {
    kind: "run",
    state: "working",
    title: "Migrate the mailer to the new queue",
    detail: "Runs pnpm vitest run test/mailer.test.ts",
    progress: { done: 3, total: 5 },
    startedAt: WORK_NOW - 252_000,
    endedAt: WORK_NOW,
  },
  {
    kind: "session",
    state: "needsMe",
    title: "Fix the flaky invoice test",
    why: "Awaits my approval · Bash",
    startedAt: WORK_NOW - 61_000,
    endedAt: WORK_NOW,
  },
  { kind: "agent", state: "held", title: "Review team/api!42" },
  {
    kind: "shell",
    state: "done",
    title: "pnpm vitest run test/invoice.test.ts",
    startedAt: WORK_NOW - 8_100,
    endedAt: WORK_NOW,
  },
  {
    kind: "workflow",
    state: "waiting",
    title: "Release the web",
    why: "Waits for the pipeline of team/web!57",
  },
  {
    kind: "monitor",
    state: "failed",
    title: "Watch the deploy of api",
    detail: "Exit code 1",
    startedAt: WORK_NOW - 400,
    endedAt: WORK_NOW,
  },
  { kind: "step", state: "stopped", title: "Update the changelog" },
  {
    kind: "other",
    state: "done",
    // Text from outside stays text, and is cut: no link, no markup, however long.
    title: `<img src=x onerror=alert(1)> [click me](javascript:alert(1)) ${"a very long title ".repeat(8)}`,
  },
] as const

/** A queue of work to put in order, written by someone else: its titles are not translated. */
export const QUEUE = [
  { id: "review", title: "Review team/api!42" },
  { id: "pipeline", title: "Fix the pipeline of team/web!57" },
  { id: "changelog", title: "Update the changelog" },
  { id: "release", title: "Release the web" },
  { id: "notes", title: "Write the notes of the release" },
] as const

/** The first of the queue starts at 14:24, each next one 7 minutes later: "14:38". */
export const startOf = (position: number): string => {
  const minutes = 14 * 60 + 24 + 7 * position
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
}

/** How long the gallery's server takes to answer a move (ms). */
export const MOVE_ANSWER_MS = 400
/** How long before the row that leaves during a gesture leaves (ms). */
export const LEAVES_AFTER_MS = 3_000

/**
 * A tree of work on three levels, written by someone else: a release, its steps, their sessions
 * and commands; one title is hostile, and stays text.
 */
export const WORK_TREE = [
  { id: "run:release", parent: null, kind: "run", state: "working", title: "Release the web" },
  { id: "run:build", parent: "run:release", kind: "step", state: "done", title: "Build" },
  {
    id: "session:build",
    parent: "run:build",
    kind: "session",
    state: "done",
    title: "Make the build pass",
  },
  {
    id: "task:build/1",
    parent: "session:build",
    kind: "shell",
    state: "done",
    title: "pnpm build",
  },
  { id: "run:test", parent: "run:release", kind: "step", state: "working", title: "Test" },
  {
    id: "session:test",
    parent: "run:test",
    kind: "session",
    state: "needsMe",
    title: "Fix the flaky invoice test",
    why: "Asks to use Bash",
  },
  {
    id: "task:test/1",
    parent: "session:test",
    kind: "shell",
    state: "working",
    title: "pnpm vitest run test/invoice.test.ts",
  },
  {
    id: "task:test/2",
    parent: "session:test",
    kind: "agent",
    state: "failed",
    title: `<img src=x onerror=alert(1)> [click me](javascript:alert(1)) ${"a very long title ".repeat(6)}`,
  },
  { id: "run:notes", parent: "run:release", kind: "step", state: "held", title: "Write the notes" },
] as const
