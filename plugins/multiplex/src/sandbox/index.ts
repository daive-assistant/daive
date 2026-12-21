import { WORKSPACE_KIND } from "@daive/sdk/contracts"
import {
  conversation,
  defineCue,
  defineSandboxPlugin,
  SandboxControl,
  type Step,
  step,
} from "@daive/sdk/sandbox"
import { Effect } from "effect"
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
/** What a session that ends plays: a few steps, then its answer. */
export const WALL_ENDS = "wall-ends"
/** What a session that fails plays. */
export const WALL_FAILS = "wall-fails"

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

/** 200 reads, 3 seconds apart: 10 minutes at work. */
const steadyWork: ReadonlyArray<Step> = Array.from({ length: 200 }, (_, n) => [
  step.wait(3_000),
  step.tool({
    tool: "Read",
    input: { file_path: FILES[n % FILES.length] },
    result: `${FILES[n % FILES.length]}: read`,
  }),
]).flat()

const CONVERSATIONS = [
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

const CUES = [
  defineCue({
    name: "wall-sessions",
    description:
      "The wall's seven sessions: three steady, one quiet, one asks, one ends, one fails",
    routes: ["/*"],
    run: () => Effect.forEach(WALL_SESSIONS, start, { discard: true }),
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
    name: "wall-seventh",
    description: "A seventh session at work: its tile says why it waits, or that it was refused",
    routes: ["/*"],
    run: () => start({ name: "types-sweep", message: "Tighten the types.", plays: WALL_STEADY }),
  }),
  defineCue({
    name: "wall-thirty",
    description: "Thirty sessions: six at work, the others end quickly",
    routes: ["/*"],
    run: () =>
      Effect.forEach(
        Array.from({ length: 30 }, (_, n) => ({
          name: `batch-${String(n + 1).padStart(2, "0")}`,
          message: `Look at part ${n + 1} of the codebase.`,
          plays: n % 5 === 0 ? WALL_STEADY : WALL_ENDS,
        })),
        start,
        { discard: true },
      ),
  }),
]

/**
 * Only the sandbox loads this: the wall's conversations and the cues that start its sessions. It
 * seeds nothing by itself: the project's seed `wall` plays `multiplex/wall-sessions`.
 */
export default defineSandboxPlugin(Multiplex, {
  cues: CUES,
  conversations: CONVERSATIONS,
})
