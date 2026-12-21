import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  HeldSessions,
  pluginClient,
  SandboxScripted,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import { ME_GRANT } from "@daive/sdk/contracts"
import { assert, describe, expect, it } from "@effect/vitest"
import { Effect, Option, Ref, Stream } from "effect"
import type { Mark } from "../src/runtime/marks.ts"
import { PROBLEM_MESSAGE_MAX, problemsOf } from "../src/runtime/problems.ts"
import type { WireEdit } from "../src/runtime/wire.ts"
import { REPO, WEBHOOKS_FILE } from "../src/sandbox/index.ts"
import {
  forgetSession,
  forgetWindow,
  type ProblemsBySession,
  problemsFor,
  reportProblems,
  turnStarted,
} from "../src/server/domain/problems.ts"
import { type Problems, VsCode } from "../src/shared/index.ts"
import { fixTextOf } from "../src/web/model/problems.ts"

/** The project of the example, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("../../../examples/vscode", import.meta.url))
const USER_HOME = "user-home"
const HOST_LOG = "extension-host.jsonl"
const HOST_COMMANDS = "extension-host-commands.jsonl"
const ERROR = 0
const WARNING = 1

const EDIT: WireEdit = {
  session: "s1",
  toolUse: "t1",
  part: 0,
  seq: 1,
  turn: 1,
  at: 1,
  file: "/r/api/src/webhooks.ts",
  tool: "Edit",
  before: "a",
  after: "b",
  everywhere: false,
  created: false,
  why: { text: "Because.", said: "claude" },
}

const diagnostic = (line: number, message: string, severity = ERROR, source?: string) => ({
  range: { start: { line: line - 1, character: 0 }, end: { line: line - 1, character: 4 } },
  message,
  severity,
  ...(source === undefined ? {} : { source }),
})

describe("the problems a window tells", () => {
  const marks: ReadonlyArray<Mark> = [{ from: 41, to: 43, edit: EDIT }]

  it("are the errors whose line Claude wrote, in the order of the lines", () => {
    expect(
      problemsOf(
        marks,
        [
          diagnostic(43, "Second.", ERROR, "ts"),
          diagnostic(42, "First.", ERROR, "ts"),
          diagnostic(10, "Not Claude's line."),
          diagnostic(41, "Only a warning.", WARNING),
          diagnostic(44, "Just below."),
        ],
        ERROR,
      ),
    ).toEqual([
      { line: 42, message: "First.", source: "ts" },
      { line: 43, message: "Second.", source: "ts" },
    ])
  })

  it("say a message on one line, 300 characters at most", () => {
    const [long] = problemsOf(marks, [diagnostic(42, `a\n${"b".repeat(400)}`)], ERROR)
    expect(long?.message.length).toBe(PROBLEM_MESSAGE_MAX)
    expect(long?.message.startsWith("a b")).toBe(true)
    expect(long?.source).toBeNull()
  })
})

describe("the problems Daive keeps", () => {
  const items = [{ line: 42, message: "No.", source: "ts" }]
  const file = "/r/api/src/webhooks.ts"

  it("go to the sessions whose edits touched the file, relative to their folder", () => {
    const all = reportProblems(new Map(), 1, file, items, ["s1", "s2"], ["s1"])
    expect(problemsFor(all, "s1", "/r/api")).toEqual([
      { file: "src/webhooks.ts", line: 42, message: "No.", source: "ts" },
    ])
    expect(problemsFor(all, "s2", "/r/api")).toEqual([])
    expect(problemsFor(all, "s1", "/elsewhere")[0]?.file).toBe(file)
  })

  it("are replaced at each message, and leave with their window or a turn that starts", () => {
    const told: ProblemsBySession = reportProblems(new Map(), 1, file, items, ["s1"], ["s1"])
    expect(problemsFor(reportProblems(told, 1, file, [], ["s1"], ["s1"]), "s1", "/r/api")).toEqual(
      [],
    )
    expect(problemsFor(forgetWindow(told, 2), "s1", "/r/api")).toHaveLength(1)
    expect(problemsFor(forgetWindow(told, 1), "s1", "/r/api")).toEqual([])
    expect(problemsFor(forgetSession(told, "s1"), "s1", "/r/api")).toEqual([])
  })

  it("a turn starts when a session runs again, not when it goes on after a question", () => {
    expect(turnStarted("idle", "running")).toBe(true)
    expect(turnStarted(undefined, "running")).toBe(true)
    expect(turnStarted("waiting", "running")).toBe(false)
    expect(turnStarted("running", "running")).toBe(false)
    expect(turnStarted("running", "idle")).toBe(false)
  })
})

/** What the fake extension host did, one event a line. */
const hostEvents = (userHome: string): ReadonlyArray<Record<string, unknown>> => {
  const file = join(userHome, HOST_LOG)
  if (!existsSync(file)) return []
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

/** The first value `look` gives that is not `undefined`, looked at every 50 ms, 20 s at most. */
const eventually = <A>(look: () => A | undefined) =>
  Effect.gen(function* () {
    while (true) {
      const found = look()
      if (found !== undefined) return found
      yield* Effect.sleep("50 millis")
    }
  }).pipe(Effect.timeout("20 seconds"))

describe("Problems on Claude's lines, in the fake extension host", () => {
  it.live(
    "an error on line 42 reaches the strip, its text goes in my message, a new turn empties it",
    () =>
      Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const sessions = yield* HeldSessions
        const hub = yield* SandboxScripted
        const client = yield* pluginClient(VsCode)
        const { home } = yield* sandbox.ListSandboxInfo()
        const userHome = join(home, USER_HOME)
        const folder = join(home, "repos", REPO)
        const file = join(folder, WEBHOOKS_FILE)
        const ask = (asked: Readonly<Record<string, unknown>>) =>
          appendFileSync(join(userHome, HOST_COMMANDS), `${JSON.stringify(asked)}\n`)

        yield* client.AddCompanion()
        yield* until(client.WatchEditors(), (state) => state.mine?.companion === "current")
        yield* sandbox.PlayConversation({ conversation: "signs-webhooks" })
        const session = yield* sessions.create({
          cwd: folder,
          title: "Sign the outgoing webhooks",
          grant: ME_GRANT,
        })
        yield* sessions.send(session.id, "Sign the webhooks, and check the receivers.")
        yield* Effect.gen(function* () {
          while (!hub.waitedFor.includes("go-on")) yield* Effect.sleep("5 millis")
        }).pipe(Effect.timeout("10 seconds"))
        const first = yield* sessions.watch(session.id).pipe(
          Stream.filter(({ event }) => event._tag === "ToolUse" && event.tool === "Edit"),
          Stream.runHead,
          Effect.map(Option.getOrThrow),
          Effect.timeout("10 seconds"),
        )
        if (first.event._tag !== "ToolUse") return assert.fail("not an edit")
        yield* client.OpenEditor({
          folder,
          at: {
            file: WEBHOOKS_FILE,
            line: 41,
            column: null,
            endLine: 43,
            find: null,
            diffWith: null,
            toolUse: first.event.id,
          },
          where: "window",
        })
        // The signed lines are marked in the window.
        yield* eventually(() =>
          hostEvents(userHome).find(
            (event) =>
              event.event === "decorated" &&
              event.file === file &&
              (event.marks as ReadonlyArray<{ from: number; to: number }>).some(
                (mark) => mark.from === 41 && mark.to === 43,
              ),
          ),
        )

        const seen = yield* Ref.make<ReadonlyArray<Problems>>([])
        yield* client.WatchProblems({ session: session.id }).pipe(
          Stream.runForEach((problems) => Ref.update(seen, (all) => [...all, problems])),
          Effect.forkScoped,
        )
        const latest = () => Effect.runSync(Ref.get(seen)).at(-1)
        yield* eventually(() => (latest() === undefined ? undefined : true))
        assert.deepStrictEqual(latest(), [])

        // An error on line 42, one on a line Claude did not write, a warning on his: the error alone.
        const message = "Argument of type 'number' is not assignable to parameter of type 'string'."
        ask({
          diagnostics: {
            file,
            items: [
              { line: 42, message, source: "ts" },
              { line: 10, message: "Not Claude's line.", source: "ts" },
              { line: 43, message: "Only a warning.", severity: WARNING },
            ],
          },
        })
        const strip = yield* eventually(() => {
          const now = latest()
          return now !== undefined && now.length > 0 ? now : undefined
        })
        assert.deepStrictEqual(strip, [{ file: WEBHOOKS_FILE, line: 42, message, source: "ts" }])

        // `Ask Claude to fix them` writes this in my message; the session goes on waiting, unsent.
        assert.strictEqual(
          fixTextOf("Fix these problems on lines you wrote:", strip),
          `Fix these problems on lines you wrote: @src/webhooks.ts#42 ${message}`,
        )
        assert.strictEqual((yield* sessions.get(session.id)).status, "running")

        // The turn goes on and ends; the next one starts: what the window saw is no longer known.
        yield* sandbox.Happen({ cue: "go-on" })
        yield* Effect.gen(function* () {
          while ((yield* sessions.get(session.id)).status !== "idle") {
            yield* Effect.sleep("20 millis")
          }
        }).pipe(Effect.timeout("10 seconds"))
        ask({ diagnostics: { file, items: [{ line: 54, message, source: "ts" }] } })
        yield* eventually(() => (latest()?.[0]?.line === 54 ? true : undefined))
        const before = Effect.runSync(Ref.get(seen)).length
        yield* sessions.send(session.id, "Fix them.")
        yield* eventually(() =>
          Effect.runSync(Ref.get(seen))
            .slice(before)
            .some((problems) => problems.length === 0)
            ? true
            : undefined,
        )
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped),
  )
})
