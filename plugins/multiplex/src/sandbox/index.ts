import { WORKSPACE_KIND } from "@daive/sdk/contracts"
import {
  conversation,
  defineCue,
  defineSandboxPlugin,
  SandboxControl,
  type Step,
  step,
} from "@daive/sdk/sandbox"
import { Clock, Effect } from "effect"
import { Multiplex } from "../shared/plugin.ts"

/** The action every session of the wall is: a new session, as `c` starts one. */
const NEW_SESSION_ACTION = "session:new"

/** The workspace of the `ready` seed. */
const API = "api"

/** What a session that works plays: one tool every 3 seconds for 10 minutes, never asking. */
export const WALL_STEADY = "wall-steady"
/** What a session that works quietly plays: one tool, then nothing for a long while. */
export const WALL_QUIET = "wall-quiet"
/** What a session that asks plays: a command waiting for my go-ahead. */
export const WALL_ASKS = "wall-asks"
/** What a session that asks a command of 30 lines plays: never allowed from a small tile. */
export const WALL_ASKS_LONG = "wall-asks-long"
/** What a session that asks to edit a file plays: never allowed from a small tile. */
export const WALL_ASKS_EDIT = "wall-asks-edit"
/** What a session that ends plays: a few steps, then its answer. */
export const WALL_ENDS = "wall-ends"
/** What a session that fails plays. */
export const WALL_FAILS = "wall-fails"
/** What the review of `team/api!42` plays: four subagents at once, two of them done fast. */
export const WALL_FANOUT = "wall-fanout"

/** The agent of the `ready` seed that reviews a merge request, by its action. */
export const REVIEW_ACTION = "agent:review"
/** The script of the `ready` seed that lists the kinds of targets: it needs neither Claude nor GitLab. */
export const LIST_TARGETS_ACTION = "script:list-targets"
/** The script of the `ready` seed that has the review agent review a merge request, then tells me. */
export const REVIEW_AND_TELL_ACTION = "script:review-and-tell"
/** How long « Review and tell me » waits in « Up next » before the queue may start it. */
export const HELD_FOR_MS = 60 * 60_000
/** `team/api!42` in the GitLab sandbox's fake, named as text: a plugin imports no other. */
const REVIEWED = { kind: "gitlab.merge_request", id: "1042" } as const

/**
 * What a steady session's side task waits for before it asks: `multiplex/wall-ask` releases the
 * oldest one, so that one tile at a time turns to « needs me ».
 */
const ASK_HOLD = "wall-ask-hold"

/** The files a steady session reads, in turn. */
const FILES = [
  "src/auth/session.ts",
  "src/auth/tokens.ts",
  "src/routes/login.ts",
  "test/auth.test.ts",
  "docs/auth.md",
] as const

/** A command Claude asks to run. */
const askToRun = (command: string, then: ReadonlyArray<Step>): Step =>
  step.askPermission({
    tool: "Bash",
    input: { command, description: `Run ${command}` },
    allowed: [step.tool({ tool: "Bash", input: { command }, result: "ok" }), ...then],
    denied: [step.say("Understood, I will not run it.")],
  })

/** A command of 30 lines: a compact card cannot show all a yes would allow. */
const LONG_COMMAND = Array.from(
  { length: 30 },
  (_, n) => `pnpm --filter api exec tsx scripts/migrate.ts --step ${n + 1}`,
).join(" && \\\n")

/** 200 reads, 3 seconds apart: 10 minutes at work. */
const steadyWork: ReadonlyArray<Step> = Array.from({ length: 200 }, (_, n) => [
  step.wait(3_000),
  step.tool({
    tool: "Read",
    input: { file_path: FILES[n % FILES.length] },
    result: `${FILES[n % FILES.length]}: read`,
  }),
]).flat()

/** A subagent of the review: it reads `files`, one every 3 seconds, `rounds` times over. */
const reviewer = (label: string, files: ReadonlyArray<string>, rounds: number): Step =>
  step.task({
    kind: "agent",
    label,
    detail: "general-purpose",
    background: true,
    steps: Array.from({ length: rounds }, () =>
      files.flatMap((file) => [
        step.wait(3_000),
        step.tool({ tool: "Read", input: { file_path: file }, result: `${file}: read` }),
      ]),
    ).flat(),
    end: { state: "done", summary: `${label}: nothing blocks.` },
  })

const CONVERSATIONS = [
  conversation(WALL_FANOUT, {
    turns: [
      [
        step.say("I review team/api!42 with four reviewers, one per part."),
        reviewer("Review the payments", ["src/pay/charge.ts"], 1),
        reviewer("Review the retries", ["src/pay/retry.ts"], 1),
        reviewer("Review the auth", ["src/auth/token.ts", "src/auth/session.ts"], 100),
        reviewer("Review the tests", ["test/pay.test.ts", "test/auth.test.ts"], 100),
        step.wait(10 * 60_000),
        step.say("The four reviews are in: nothing blocks the merge."),
      ],
    ],
  }),
  conversation(WALL_STEADY, {
    turns: [
      [
        step.say("I work through the files one by one."),
        step.task({
          kind: "shell",
          label: "pnpm test --watch",
          background: true,
          steps: [step.waitCue({ name: ASK_HOLD }), askToRun("pnpm test --filter api", [])],
        }),
        ...steadyWork,
        step.say("I went through every file."),
      ],
    ],
  }),
  conversation(WALL_QUIET, {
    turns: [
      [
        step.say("I run the checkout test until it fails."),
        step.tool({
          tool: "Bash",
          input: { command: "pnpm test checkout" },
          result: "1 passed",
        }),
        step.wait(60 * 60_000),
        step.say("It never failed in an hour."),
      ],
    ],
  }),
  conversation(WALL_ASKS, {
    turns: [
      [
        step.say("I need to run the tests of the api to go on."),
        askToRun("pnpm test --filter api", [step.say("They pass.")]),
      ],
    ],
  }),
  conversation(WALL_ASKS_LONG, {
    turns: [
      [
        step.say("I need to run the migration script to go on."),
        askToRun(LONG_COMMAND, [step.say("The migration ran.")]),
      ],
    ],
  }),
  conversation(WALL_ASKS_EDIT, {
    turns: [
      [
        step.say("I need to change how the tokens expire."),
        step.askPermission({
          tool: "Edit",
          input: {
            file_path: "src/auth/tokens.ts",
            old_string: "const EXPIRES_IN = 3_600",
            new_string: "const EXPIRES_IN = 900",
          },
          allowed: [
            step.tool({
              tool: "Edit",
              input: {
                file_path: "src/auth/tokens.ts",
                old_string: "const EXPIRES_IN = 3_600",
                new_string: "const EXPIRES_IN = 900",
              },
              result: "The file src/auth/tokens.ts has been updated.",
            }),
            step.say("Tokens now expire after 15 minutes."),
          ],
          denied: [step.say("Understood, I leave the tokens as they are.")],
        }),
      ],
    ],
  }),
  conversation(WALL_ENDS, {
    turns: [
      [
        step.say("I bump Node to 24."),
        step.tool({ tool: "Read", input: { file_path: ".nvmrc" }, result: "22" }),
        step.wait(1_500),
        step.tool({ tool: "Read", input: { file_path: "package.json" }, result: "{}" }),
        step.say("Node is at 24 in `.nvmrc` and `engines`."),
      ],
    ],
  }),
  conversation(WALL_FAILS, {
    turns: [
      [
        step.say("I write the changelog since the last release."),
        step.wait(1_000),
        step.fail("I could not find the last release tag."),
      ],
    ],
  }),
]

/** A session of the wall: named, with a first message, playing `plays`. */
interface WallSession {
  readonly name: string
  readonly message: string
  readonly plays: string
}

/** The seed `wall`'s sessions, in the order they arrive: five at work at most. */
export const WALL_SESSIONS: ReadonlyArray<WallSession> = [
  { name: "api-auth-refactor", message: "Refactor the auth of the api.", plays: WALL_STEADY },
  { name: "docs-sweep", message: "Sweep the docs for dead links.", plays: WALL_STEADY },
  {
    name: "triage-bot on team/web!311",
    message: "Triage the comments of team/web!311.",
    plays: WALL_STEADY,
  },
  { name: "fix flaky checkout test", message: "Fix the flaky checkout test.", plays: WALL_QUIET },
  { name: "pairing-notes", message: "Write the notes of our pairing.", plays: WALL_ASKS },
  { name: "bump-node-24", message: "Bump Node to 24.", plays: WALL_ENDS },
  { name: "changelog", message: "Write the changelog.", plays: WALL_FAILS },
]

/** Starts `session` as `c` would: a new session in `api`, its first message sent. */
const start = (session: WallSession) =>
  Effect.gen(function* () {
    const control = yield* SandboxControl
    yield* control.playConversation(session.plays, { action: NEW_SESSION_ACTION })
    yield* control.launch({
      action: NEW_SESSION_ACTION,
      targets: [{ kind: WORKSPACE_KIND, id: API }],
      inputs: { name: session.name, message: session.message },
    })
  })

/**
 * The sessions `multiplex/wall-thirty` opens: with the seed's seven, thirty. None is sent a first
 * message: a turn a run sends never waits for a place, so thirty at work would pass the six
 * places and the processes Daive opens at most. Each waits for my first message, and no process
 * opens for it.
 */
export const THIRTY_MORE = 23

/** Opens the session `name` in `api` as `c` would, with no first message: it waits for mine. */
const waiting = (name: string) =>
  Effect.gen(function* () {
    yield* (yield* SandboxControl).launch({
      action: NEW_SESSION_ACTION,
      targets: [{ kind: WORKSPACE_KIND, id: API }],
      inputs: { name },
    })
  })

/**
 * The roots of the wall beyond its sessions: « List the kinds of targets » run on `api`, ended
 * before the cue gives its hand back (a run without a session: its tile opens as a run), the agent
 * `review` on `team/api!42`, whose session fans out to four subagents (one tile, four marks), and
 * « Review and tell me » on the same merge request, held in « Up next » for an hour with its reason
 * (`notBefore`): a held run is no tile.
 */
const roots = Effect.gen(function* () {
  const control = yield* SandboxControl
  const listed = yield* control.launch({
    action: LIST_TARGETS_ACTION,
    targets: [{ kind: WORKSPACE_KIND, id: API }],
  })
  yield* control.ended(listed)
  yield* control.playConversation(WALL_FANOUT, { action: REVIEW_ACTION })
  yield* control.launch({ action: REVIEW_ACTION, targets: [REVIEWED] })
  const now = yield* Clock.currentTimeMillis
  yield* control.launch({
    action: REVIEW_AND_TELL_ACTION,
    targets: [REVIEWED],
    notBefore: now + HELD_FOR_MS,
  })
})

const CUES = [
  defineCue({
    name: "wall-sessions",
    description:
      "The wall's seven sessions: three steady, one quiet, one asks, one ends, one fails",
    routes: ["/*"],
    run: () => Effect.forEach(WALL_SESSIONS, start, { discard: true }),
  }),
  defineCue({
    name: "wall-roots",
    description:
      "« List the kinds of targets » ended on api, the review of team/api!42 fanning out to four subagents, and « Review and tell me » held in Up next for an hour",
    routes: ["/*"],
    run: () => roots,
  }),
  defineCue({
    name: "wall-arrive",
    description:
      "The next session I open works steadily: it takes a new seat, and the others stay where they are",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        yield* (yield* SandboxControl).playConversation(WALL_STEADY)
      }),
  }),
  defineCue({
    name: "wall-ask",
    description: "One steady session asks to run the tests: its tile needs me",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        yield* (yield* SandboxControl).releaseOne(ASK_HOLD)
      }),
  }),
  defineCue({
    name: "wall-asks-long",
    description:
      "A session asks to run a command of 30 lines: its tile says Read and answer, never Allow",
    routes: ["/*"],
    run: () =>
      start({ name: "migrate-db", message: "Migrate the database.", plays: WALL_ASKS_LONG }),
  }),
  defineCue({
    name: "wall-asks-edit",
    description: "A session asks to edit a file: its tile says Read and answer, never Allow",
    routes: ["/*"],
    run: () =>
      start({ name: "token-expiry", message: "Shorten the tokens' life.", plays: WALL_ASKS_EDIT }),
  }),
  defineCue({
    name: "wall-seventh",
    description:
      "A seventh session at work, opened by a run, whose first turn never waits for a place: send a message to a session that ended to see one wait, its tile saying why",
    routes: ["/*"],
    run: () => start({ name: "types-sweep", message: "Tighten the types.", plays: WALL_STEADY }),
  }),
  defineCue({
    name: "wall-thirty",
    description: `${THIRTY_MORE} sessions more, which wait for my first message: with the seed's seven, thirty sessions, six at work`,
    routes: ["/*"],
    run: () =>
      Effect.forEach(
        Array.from({ length: THIRTY_MORE }, (_, n) => `batch-${String(n + 1).padStart(2, "0")}`),
        waiting,
        { discard: true },
      ),
  }),
]

/**
 * Only the sandbox loads this: the wall's conversations and the cues that start its sessions and
 * its runs. It seeds nothing by itself: the project's seed `wall` plays `multiplex/wall-sessions`,
 * then `multiplex/wall-roots`.
 */
export default defineSandboxPlugin(Multiplex, {
  cues: CUES,
  conversations: CONVERSATIONS,
})
