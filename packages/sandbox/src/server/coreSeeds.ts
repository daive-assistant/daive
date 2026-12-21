import {
  AssistantText,
  AssistantThinking,
  ME_GRANT,
  nextOf,
  PRESENCE_DAYS,
  type Run,
  Session,
  SessionSpec,
  type Span,
  ToolResult,
  ToolUse,
  UserMessage,
} from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import type { RepoSpec } from "@daive/sdk/sandbox"

/**
 * The core's repositories of every sandbox: `api`, which `ready` adds as a workspace, and `web`,
 * which stays a plain folder. Small, made-up projects; nothing of a real one. `api` holds what git
 * ignores too (`.env.local`, `node_modules`), which its new worktrees get.
 */
export const CORE_REPOS: ReadonlyArray<RepoSpec> = [
  {
    name: "api",
    files: {
      "README.md": "# api\n\nThe API of the sandbox's made-up product.\n",
      // What git ignores, kept out of the commit: a new worktree Daive makes gets them.
      ".gitignore": "node_modules/\n.env.local\n",
      ".env.local": "API_KEY=sandbox-not-a-secret\n",
      "node_modules/left-pad/package.json": `${JSON.stringify(
        { name: "left-pad", version: "1.3.0", type: "module", main: "index.js" },
        null,
        2,
      )}\n`,
      "node_modules/left-pad/index.js":
        'export default (text, length, char = " ") => String(text).padStart(length, char)\n',
      "package.json": `${JSON.stringify(
        {
          name: "api",
          private: true,
          type: "module",
          scripts: { test: "node --test" },
        },
        null,
        2,
      )}\n`,
      "src/index.js": 'export const health = () => ({ status: "ok" })\n',
      "src/index.test.js":
        'import assert from "node:assert"\nimport { test } from "node:test"\nimport { health } from "./index.js"\n\ntest("health", () => assert.deepStrictEqual(health(), { status: "ok" }))\n',
    },
    // Branches on the remote, as work under way would be.
    branches: [
      {
        name: "fix-login-redirect",
        pushed: true,
        files: {
          "src/login.js":
            'export const afterLogin = (next) => (next?.startsWith("/") ? next : "/")\n',
        },
      },
      {
        name: "audit-export",
        pushed: true,
        files: {
          "src/audit.js":
            'export const toCsv = (rows) => rows.map((row) => row.join(",")).join("\\n")\n',
        },
      },
      // The branches of other merge requests of the fake GitLab, which an agent checks out.
      {
        name: "rate-limit",
        pushed: true,
        files: { "src/limit.js": "export const RATE_LIMIT = 100\n" },
      },
      {
        name: "docs-health",
        pushed: true,
        files: { "docs/health.md": '# Health\n\n`GET /health` answers `{ status: "ok" }`.\n' },
      },
      {
        name: "catalog-cache",
        pushed: true,
        files: { "src/cache.js": "export const cache = new Map()\n" },
      },
    ],
  },
  {
    name: "web",
    files: {
      "README.md": "# web\n\nThe web front of the sandbox's made-up product.\n",
      "index.html":
        '<!doctype html>\n<html lang="en">\n  <head><title>web</title></head>\n  <body><main id="app"></main></body>\n</html>\n',
    },
  },
]

/** The workspace `ready` adds: the repository `api`. */
export const READY_WORKSPACE = "api"

/**
 * The sessions `ready` holds in its workspace, never started: one in its folder, one in a
 * worktree of its own.
 */
export const READY_SESSIONS: ReadonlyArray<{
  readonly title: string
  readonly isolated: boolean
}> = [
  { title: "Look around the API", isolated: false },
  { title: "Add a version endpoint", isolated: true },
]

/** When Daive starts on a weekday of `ready`'s past, and when it stops. */
export const READY_DAY = { from: "07:45", to: "18:30" } as const

/**
 * The two mornings of the last five weekdays when Daive started after 08:00: the older one after
 * it was not running (`off`), the newer one after the machine slept (`asleep`).
 */
export const READY_WAKES: ReadonlyArray<{ readonly at: string; readonly after: "off" | "asleep" }> =
  [
    { at: "08:52", after: "off" },
    { at: "09:10", after: "asleep" },
  ]

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * When Daive ran over the two weeks before `now` in `zone`, as `ready` keeps it: each weekday from
 * 07:45 to 18:30, the machine asleep between; on the second and the fourth of the last five
 * weekdays, it started at 08:52 and 09:10 (`READY_WAKES`). Only days over by `now`. Pure.
 */
export const readyPresence = (now: number, zone: string): ReadonlyArray<Span> => {
  const weekdays = ["mon", "tue", "wed", "thu", "fri"] as const
  const everyDayAt = (time: string, after: number) =>
    nextOf(
      { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], at: [time] },
      after,
      zone,
    )
  const days: Array<{ readonly from: number; readonly to: number }> = []
  let at = now - PRESENCE_DAYS * DAY_MS
  for (;;) {
    const from = nextOf({ _tag: "Days", days: [...weekdays], at: [READY_DAY.from] }, at, zone)
    if (from === null || from > now) break
    const to = everyDayAt(READY_DAY.to, from)
    if (to === null || to > now) break
    days.push({ from, to })
    at = from
  }
  const lastFive = days.length - 5
  return days.map(({ from, to }, index): Span => {
    const wake =
      index === lastFive + 1 ? READY_WAKES[0] : index === lastFive + 3 ? READY_WAKES[1] : undefined
    const start = wake === undefined ? from : (everyDayAt(wake.at, from) ?? from)
    return { from: start, to, after: index === 0 ? null : (wake?.after ?? "asleep") }
  })
}

/**
 * How long a past `heavy` holds, on top of `ready`: what the bench (`pnpm bench`) and the Devtools'
 * tab "Speed" measure on. Written as files before any service opens them (`writeHeavySeed`), never
 * played.
 */
export interface HeavyShape {
  /** Sessions at rest in the workspace `api`, each a short exchange. */
  readonly resting: number
  /** The entries of each long conversation: one in a single turn, one over `turns` turns. */
  readonly entries: number
  /** The turns of the second long conversation. */
  readonly turns: number
  /** Finished runs, the newest first. */
  readonly runs: number
}

/** `heavy` as `daive sandbox --seed heavy` writes it. */
export const HEAVY: HeavyShape = { resting: 60, entries: 2000, turns: 80, runs: 200 }

/** The title of the long conversation of one turn: an agent's run, which never folds by turn. */
export const HEAVY_ONE_TURN_TITLE = "Migrate the mailer to the new queue"
/** The title of the long conversation of many turns. */
export const HEAVY_MANY_TURNS_TITLE = "Review the billing module, turn by turn"

/** What a transcript of the scripted Claude Code holds, as `claude-code.json` keeps it. */
export type HeavyEvent = UserMessage | AssistantText | AssistantThinking | ToolUse | ToolResult

/** A session `heavy` holds, with what its scripted Claude Code keeps of it. */
export interface HeavySession {
  readonly session: Session
  readonly spec: SessionSpec
  readonly transcript: ReadonlyArray<HeavyEvent>
}

/** The files the long past works on: made up, in the repository `api`. */
const PAST_FILES = [
  "src/notifications/mailer.ts",
  "src/queue/worker.ts",
  "src/queue/retry.ts",
  "src/billing/invoice.ts",
  "src/billing/customer.ts",
  "src/users/service.ts",
  "test/mailer.test.ts",
  "test/queue.test.ts",
]

/** The call `index` of a long past, `id` its tool id: a read, a search, an edit or a test. */
const callOf = (id: string, index: number): readonly [ToolUse, ToolResult] => {
  const file = PAST_FILES[index % PAST_FILES.length] ?? "src/index.ts"
  const failed = index % 37 === 36
  switch (index % 4) {
    case 0:
      return [
        new ToolUse({ id, tool: "Read", input: { file_path: file } }),
        new ToolResult({
          id,
          isError: false,
          text: `     1\texport const step${index} = (job: Job) => queue.push(job)\n     2\t`,
        }),
      ]
    case 1:
      return [
        new ToolUse({ id, tool: "Grep", input: { pattern: `step${index}`, path: "src" } }),
        new ToolResult({ id, isError: false, text: `${file}\nsrc/index.ts` }),
      ]
    case 2:
      return [
        new ToolUse({
          id,
          tool: "Edit",
          input: {
            file_path: file,
            old_string: `mailer.send(job${index})`,
            new_string: `queue.push(job${index})`,
          },
        }),
        new ToolResult({
          id,
          isError: false,
          text: `The file ${file} has been updated successfully.`,
        }),
      ]
    default:
      return [
        new ToolUse({
          id,
          tool: "Bash",
          input: { command: "pnpm vitest run test/mailer.test.ts", description: "Run the tests" },
        }),
        new ToolResult({
          id,
          isError: failed,
          text: failed
            ? " FAIL test/mailer.test.ts > sends once\nExpected 1 call, got 2"
            : " ✓ test/mailer.test.ts (6 tests) 12ms",
        }),
      ]
  }
}

/**
 * A transcript of exactly `entries` events over `turns` turns (at least two events each): each
 * turn my message, Claude's calls two by two (a thought and a word every fifteenth), and its
 * answer. Tool ids start with `prefix`. Pure.
 */
export const heavyTranscript = (
  entries: number,
  turns: number,
  prefix: string,
): ReadonlyArray<HeavyEvent> => {
  const count = Math.max(1, Math.min(turns, Math.floor(entries / 2)))
  const events: Array<HeavyEvent> = []
  let calls = 0
  for (let turn = 0; turn < count; turn++) {
    const size = Math.floor(entries / count) + (turn < entries % count ? 1 : 0)
    events.push(
      new UserMessage({
        text:
          turn === 0
            ? "Move the mailer to the new queue, file by file, and keep the tests green."
            : `Go on with part ${turn + 1}.`,
      }),
    )
    let middle = size - 2
    if (middle % 2 === 1) {
      events.push(new AssistantThinking({ text: `Part ${turn + 1}: what is left to move.` }))
      middle -= 1
    }
    for (let unit = 0; unit < middle / 2; unit++) {
      if (unit % 15 === 14) {
        events.push(
          new AssistantThinking({ text: "The retries must not send a mail twice." }),
          new AssistantText({ text: `${calls} steps done; the queue takes the next jobs.` }),
        )
        continue
      }
      events.push(...callOf(`${prefix}-${calls}`, calls))
      calls += 1
    }
    events.push(
      new AssistantText({
        text: `Part ${turn + 1} is done: the jobs go through \`queue.push\`, and the tests pass.`,
      }),
    )
  }
  return events
}

/** A session id of `heavy`, `index` from 1: the shape of Claude Code's own. */
export const heavySessionId = (index: number): string =>
  `5e55a000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`

/**
 * The sessions `heavy` holds in the workspace `api` (folder `cwd`), all at rest: the two long
 * conversations, then `shape.resting` short ones, the newest first, the last change at `now`. Pure.
 */
export const heavySessions = (
  cwd: string,
  now: number,
  shape: HeavyShape = HEAVY,
): ReadonlyArray<HeavySession> => {
  const held = (
    index: number,
    title: string,
    transcript: ReadonlyArray<HeavyEvent>,
  ): HeavySession => {
    const at = now - index * 60_000
    return {
      session: new Session({
        id: heavySessionId(index),
        title,
        cwd,
        status: "idle",
        model: null,
        effort: null,
        permissionMode: "default",
        origin: null,
        run: null,
        workspace: READY_WORKSPACE,
        worktree: null,
        result: null,
        readOutside: false,
        grant: ME_GRANT,
        createdAt: at - 3_600_000,
        updatedAt: at,
        started: true,
        live: false,
        pending: [],
        queued: [],
        costUsd: 0,
        lastWords: null,
        lastTool: null,
        context: null,
        receipt: null,
      }),
      spec: new SessionSpec({ cwd, workspace: READY_WORKSPACE, title, grant: ME_GRANT }),
      transcript,
    }
  }
  return [
    held(1, HEAVY_ONE_TURN_TITLE, heavyTranscript(shape.entries, 1, "toolu_heavy_one")),
    held(
      2,
      HEAVY_MANY_TURNS_TITLE,
      heavyTranscript(shape.entries, shape.turns, "toolu_heavy_many"),
    ),
    ...Array.from({ length: shape.resting }, (_, at) =>
      held(at + 3, `Look at part ${at + 1} of the API`, [
        new UserMessage({ text: `What does part ${at + 1} of the API do?` }),
        new AssistantText({ text: `Part ${at + 1} answers the health check and nothing else.` }),
      ]),
    ),
  ]
}

/** The words of the finished runs of `heavy`. */
const RUN_LABELS = [
  "Fix the flaky invoice test",
  "Update the changelog",
  "Review the retry policy",
  "Rename getUser to fetchUser",
]

/**
 * The finished runs `heavy` keeps (`shape.runs`), the newest first, one a minute before `now`:
 * mostly succeeded, some failed or cancelled, on the workspace `api` (folder `cwd`). Pure.
 */
export const heavyRuns = (
  cwd: string,
  now: number,
  shape: HeavyShape = HEAVY,
): ReadonlyArray<Run> =>
  Array.from({ length: shape.runs }, (_, index): Run => {
    const subject = { kind: "session", name: "new" }
    const endedAt = now - (index + 1) * 60_000
    const startedAt = endedAt - 45_000
    const status = index % 23 === 22 ? "cancelled" : index % 9 === 8 ? "failed" : "succeeded"
    return {
      id: `heavy-run-${String(index + 1).padStart(4, "0")}`,
      subject,
      digest: "heavy",
      label: literal(`${RUN_LABELS[index % RUN_LABELS.length]} #${index + 1}`),
      targets: {},
      placement: { workspace: READY_WORKSPACE, checkout: { _tag: "Main" }, path: cwd },
      launchedBy: { _tag: "Me" },
      parent: null,
      grant: ME_GRANT,
      sessions: [],
      status,
      waits: [],
      waitingForMe: false,
      readOutside: false,
      result: null,
      produced: [],
      error: status === "failed" ? literal("The tests failed.") : null,
      paused: false,
      abandoning: false,
      receipt: null,
      base: null,
      changed: null,
      exit: null,
      limit: null,
      usage: { costUsd: 0.04, durationMs: 45_000, turns: 3 },
      hold: null,
      claims: { folder: null, target: null, claude: false },
      group: null,
      tell: null,
      checked: null,
      now: null,
      createdAt: startedAt - 1_000,
      startedAt,
      endedAt,
      updatedAt: endedAt,
      request: { subject, targets: {}, inputs: {}, workspace: null, seen: "heavy" },
      inputs: [],
      outputs: {},
      outputForm: null,
      declared: null,
      fromParent: null,
      page: null,
      checks: null,
    }
  })
