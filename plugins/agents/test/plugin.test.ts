import { writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import {
  isTextKey,
  literal,
  newDraftId,
  type Refused,
  type Session,
  type SessionEntry,
  subjectKey,
} from "@daive/sdk/contracts"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import sandbox from "../src/sandbox/index.ts"
import { type AgentDocument, AgentRpcs, DOCUMENT_VERSION } from "../src/shared/index.ts"

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

/** An agent launched on a workspace: one input, which its instructions use. */
const review: AgentDocument = {
  version: DOCUMENT_VERSION,
  name: "review-branch",
  label: "Review the branch",
  description: "Reads the branch and gives me a review.",
  instructions: "Review the changes of {{ branch }}.",
  inputs: [{ name: "branch", type: "branch", label: literal("Branch") }],
  bindings: [],
}

/** The first value of `stream` that `ok` accepts, within 10 seconds. */
const first = <A, E, R>(stream: Stream.Stream<A, E, R>, ok: (value: A) => boolean) =>
  stream.pipe(
    Stream.filter(ok),
    Stream.runHead,
    Effect.timeout("10 seconds"),
    Effect.map(Option.getOrThrow),
  )

/** The key of a refusal's sentence. */
const keyOf = (error: { readonly message: unknown }) => {
  const message = error.message as Parameters<typeof isTextKey>[0]
  return isTextKey(message) ? message.key : null
}

const issuesOf = (issues: ReadonlyArray<{ readonly at?: string; readonly code: string }>) =>
  issues.map((issue) => `${issue.code}@${issue.at ?? ""}`)

/** The problems a refusal gives, by field. */
const refusedIssuesOf = (error: Refused | { readonly _tag: string }) =>
  issuesOf(error._tag === "Refused" ? ((error as Refused).issues ?? []) : [])

// Real sockets and timers: run on the live clock instead of TestClock. The sandbox entry's
// conversations are given to the scripted Claude Code, as the sandbox gives them.
layer(TestApp({ plugins: [PLUGIN], conversations: sandbox.conversations ?? [] }), {
  excludeTestServices: true,
})("the agents plugin", (it) => {
  it.effect("loads, and brings the kind of action agent to the catalog", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const snapshot = yield* client.WatchCatalog().pipe(
        Stream.filter((one) => one.actionKinds.some((kind) => kind.kind === "agent")),
        Stream.runHead,
        Effect.timeout("10 seconds"),
        Effect.map(Option.getOrThrow),
      )
      assert.deepStrictEqual(
        snapshot.actionKinds.map((kind) => [kind.kind, kind.plugin]),
        [
          ["session", "core"],
          ["agent", "agents"],
        ],
      )
    }),
  )

  describe("an agent", () => {
    it.effect("is saved as its file, listed, and offered by the catalog as an action", () =>
      Effect.gen(function* () {
        const agents = yield* pluginClient("agents", AgentRpcs)
        const core = yield* coreClient
        const saved = yield* agents.SaveAgent({ document: review, previous: null, base: null })
        assert.deepStrictEqual(saved.issues, [])
        assert.deepStrictEqual(saved.document, review)
        assert.strictEqual(saved.name, "review-branch")
        // What the person writes lives in their agents' folder: the sandbox's, never a project.
        assert.match(saved.file, /\/authored\/agents\/review-branch\.json$/)

        const listed = yield* first(agents.WatchAgents(), (all) =>
          all.some((one) => one.name === "review-branch"),
        )
        assert.deepStrictEqual(listed.find((one) => one.name === "review-branch")?.document, review)

        const subject = { kind: "agent", name: "review-branch" }
        const catalog = yield* first(core.WatchCatalog(), (snapshot) =>
          snapshot.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
        )
        const launchable = catalog.launchables.find(
          (one) => subjectKey(one.subject) === subjectKey(subject),
        )
        assert.deepStrictEqual(launchable?.label, literal("Review the branch"))
        assert.deepStrictEqual(
          launchable?.inputs.map((one) => one.name),
          ["branch"],
        )
        assert.deepStrictEqual(launchable?.issues, [])

        // Saved again from what the editor read: the same file, changed.
        const changed = yield* agents.SaveAgent({
          document: { ...review, description: "A shorter review." },
          previous: "review-branch",
          base: saved.digest,
        })
        assert.strictEqual(changed.document?.description, "A shorter review.")
        // From what it read before that save: refused, the file changed since.
        const stale = yield* Effect.flip(
          agents.SaveAgent({ document: review, previous: "review-branch", base: saved.digest }),
        )
        assert.strictEqual(keyOf(stale), "agents.refused.changed")
      }),
    )

    it.effect("is refused with its problems, by field, and nothing is written", () =>
      Effect.gen(function* () {
        const agents = yield* pluginClient("agents", AgentRpcs)
        const error = yield* Effect.flip(
          agents.SaveAgent({
            document: { ...review, name: "Not A Name", instructions: "Fix {{ nothing }}" },
            previous: null,
            base: null,
          }),
        )
        assert.strictEqual(keyOf(error), "agents.refused.invalid")
        assert.deepStrictEqual(refusedIssuesOf(error), [
          "agents.issue.nameInvalid@name",
          "agents.issue.unknownInput@instructions",
        ])
        const listed = yield* first(agents.WatchAgents(), () => true)
        assert.isFalse(listed.some((one) => one.document?.instructions === "Fix {{ nothing }}"))
      }),
    )

    it.effect("written by hand, is listed with its problems, and the catalog says why", () =>
      Effect.gen(function* () {
        const agents = yield* pluginClient("agents", AgentRpcs)
        const core = yield* coreClient
        const saved = yield* agents.SaveAgent({
          document: { ...review, name: "by-the-page" },
          previous: null,
          base: null,
        })
        const folder = dirname(saved.file)
        // A hand edit gone wrong, and a file that is not an agent at all.
        writeFileSync(
          join(folder, "by-hand.json"),
          JSON.stringify({ ...review, name: "by-hand", instructions: "Fix {{ nothing }}" }),
        )
        writeFileSync(join(folder, "broken.json"), "{ not json")
        const listed = yield* first(
          agents.WatchAgents(),
          (all) =>
            all.some((one) => one.name === "by-hand") && all.some((one) => one.name === "broken"),
        )
        const byHand = listed.find((one) => one.name === "by-hand")
        assert.deepStrictEqual(issuesOf(byHand?.issues ?? []), [
          "agents.issue.unknownInput@instructions",
        ])
        const broken = listed.find((one) => one.name === "broken")
        assert.isNull(broken?.document)
        assert.strictEqual(broken?.issues.length, 1)

        // Still offered, with its problems: a menu says why it cannot run.
        const catalog = yield* first(core.WatchCatalog(), (snapshot) =>
          snapshot.launchables.some((one) => one.subject.name === "by-hand"),
        )
        assert.deepStrictEqual(
          issuesOf(catalog.launchables.find((one) => one.subject.name === "by-hand")?.issues ?? []),
          ["agents.issue.unknownInput@instructions"],
        )

        // Both can be removed, like a saved one.
        yield* agents.DeleteAgent({ name: "by-hand" })
        yield* agents.DeleteAgent({ name: "broken" })
        yield* agents.DeleteAgent({ name: "by-the-page" })
        const after = yield* first(
          agents.WatchAgents(),
          (all) => !all.some((one) => ["by-hand", "broken", "by-the-page"].includes(one.name)),
        )
        assert.isFalse(after.some((one) => one.name === "by-hand"))
        const gone = yield* first(
          core.WatchCatalog(),
          (snapshot) => !snapshot.launchables.some((one) => one.subject.name === "by-the-page"),
        )
        assert.isFalse(gone.launchables.some((one) => one.subject.name === "by-the-page"))
        // An agent that is not there: refused with its name.
        const missing = yield* Effect.flip(agents.DeleteAgent({ name: "by-hand" }))
        assert.strictEqual(keyOf(missing), "agents.refused.unknown")
      }),
    )
  })

  describe("a draft of a new agent", () => {
    it.effect("is made on disk, followed, written, then saved once as an agent", () =>
      Effect.gen(function* () {
        const agents = yield* pluginClient("agents", AgentRpcs)
        const { id } = yield* agents.CreateAgentDraft({
          id: newDraftId(Date.now(), Math.random()),
          document: { ...review, name: "", label: "" },
          origin: "template:review",
        })
        const listed = yield* first(agents.WatchAgentDrafts(), (all) =>
          all.some((one) => one.id === id),
        )
        assert.strictEqual(listed.find((one) => one.id === id)?.origin, "template:review")
        // A draft is not an agent: the catalog does not offer it.
        const saved = yield* first(agents.WatchAgents(), () => true)
        assert.isFalse(saved.some((one) => one.name === ""))

        const opened = yield* first(agents.WatchAgentDraft({ id }), (one) => one._tag === "Draft")
        if (opened._tag !== "Draft") return assert.fail("no draft")
        const drafted = { ...review, name: "drafted", label: "Drafted" }
        const written = yield* agents.WriteAgentDraft({
          id,
          document: drafted,
          base: opened.entry.digest,
        })
        assert.strictEqual(written.document?.label, "Drafted")
        // Written over since I read it (by Claude): my stale base is refused.
        const stale = yield* Effect.flip(
          agents.WriteAgentDraft({ id, document: review, base: opened.entry.digest }),
        )
        assert.strictEqual(stale._tag, "Refused")
        yield* first(
          agents.WatchAgentDraft({ id }),
          (one) => one._tag === "Draft" && one.entry.document?.label === "Drafted",
        )
        yield* first(agents.WatchAgentDrafts(), (all) =>
          all.some((one) => one.id === id && one.title === "Drafted"),
        )

        // The first "Create the agent": an agent, and the draft gone.
        const promoted = yield* agents.PromoteAgentDraft({ id, document: drafted })
        assert.strictEqual(promoted.name, "drafted")
        assert.deepStrictEqual(promoted.issues, [])
        const gone = yield* first(agents.WatchAgentDraft({ id }), (one) => one._tag === "Gone")
        assert.deepStrictEqual(gone, { _tag: "Gone", savedAs: "drafted" })
        yield* first(agents.WatchAgents(), (all) => all.some((one) => one.name === "drafted"))
        const drafts = yield* first(agents.WatchAgentDrafts(), (all) =>
          all.every((one) => one.id !== id),
        )
        assert.isFalse(drafts.some((one) => one.id === id))
      }),
    )

    it.effect("is refused with its problems when it is not ready, stays, then is thrown away", () =>
      Effect.gen(function* () {
        const agents = yield* pluginClient("agents", AgentRpcs)
        const { id } = yield* agents.CreateAgentDraft({
          id: newDraftId(Date.now(), Math.random()),
          document: review,
          origin: null,
        })
        const error = yield* Effect.flip(
          agents.PromoteAgentDraft({ id, document: { ...review, name: "" } }),
        )
        assert.deepStrictEqual(refusedIssuesOf(error), ["agents.issue.nameEmpty@name"])
        const still = yield* first(agents.WatchAgentDraft({ id }), () => true)
        assert.strictEqual(still._tag, "Draft")
        yield* agents.DiscardAgentDraft({ id })
        const gone = yield* first(
          agents
            .WatchAgentDraft({ id })
            .pipe(Stream.catch(() => Stream.make({ _tag: "Gone" as const, savedAs: null }))),
          (one) => one._tag === "Gone",
        )
        assert.deepStrictEqual(gone, { _tag: "Gone", savedAs: null })
        const drafts = yield* first(agents.WatchAgentDrafts(), (all) =>
          all.every((one) => one.id !== id),
        )
        assert.isFalse(drafts.some((one) => one.id === id))
      }),
    )
  })

  describe("the Author", () => {
    it.effect("reads my agents and proposes one as a card, which saves nothing", () =>
      Effect.gen(function* () {
        const agents = yield* pluginClient("agents", AgentRpcs)
        const core = yield* coreClient
        yield* agents.SaveAgent({
          document: { ...review, name: "known" },
          previous: null,
          base: null,
        })
        const { session } = yield* agents.OpenAuthor({ agent: null, title: "Create with Claude" })
        const opened = (yield* first(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
          all.some((one) => one.id === session),
        )).find((one) => one.id === session)
        assert.strictEqual(opened?.origin?.plugin, "agents")
        assert.strictEqual(opened?.origin?.kind, "author")
        assert.strictEqual(opened?.title, "Create with Claude")

        yield* core.SendToSession({
          id: session,
          text: "/conversation agent-author I want a review of security.",
        })
        const entries = yield* core.WatchSession({ id: session }).pipe(
          Stream.takeUntil((entry: SessionEntry) => entry.event._tag === "TurnFinished"),
          Stream.runCollect,
          Effect.timeout("10 seconds"),
        )
        const events = [...entries].map((entry) => entry.event)
        const resultOf = (tool: string) => {
          const use = events.find(
            (event) => event._tag === "ToolUse" && event.tool === `mcp__daive__${tool}`,
          )
          const result = events.find(
            (event) =>
              event._tag === "ToolResult" && use?._tag === "ToolUse" && event.id === use.id,
          )
          return { use, result: result?._tag === "ToolResult" ? result : undefined }
        }

        // It read my agents through its tool.
        const listed = resultOf("agents_list_agents")
        assert.isFalse(listed.result?.isError)
        assert.include(listed.result?.text ?? "", '"name":"known"')

        // The card: the whole document and why, with the problems this Daive sees in it. Only
        // this plugin is loaded here: no plugin brings merge requests, which it says.
        const proposed = resultOf("agents_propose_agent")
        const input =
          proposed.use?._tag === "ToolUse"
            ? (proposed.use.input as { readonly document: AgentDocument; readonly why: string })
            : undefined
        assert.strictEqual(input?.document.name, "security-review")
        assert.include(input?.why ?? "", "security risks")
        assert.isFalse(proposed.result?.isError)
        const answer = JSON.parse(proposed.result?.text ?? "{}") as {
          readonly saved: boolean
          readonly problems: ReadonlyArray<{ readonly at: string; readonly code: string }>
        }
        assert.isFalse(answer.saved)
        assert.deepStrictEqual(
          answer.problems.map((one) => `${one.code}@${one.at}`),
          ["agents.issue.kindMissing@bindings.0.kind"],
        )
        const after = yield* first(agents.WatchAgents(), () => true)
        assert.isFalse(after.some((one) => one.name === "security-review"))
      }),
    )
  })
})
