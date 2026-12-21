import { literal, type RunResult, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { toolOf } from "@daive/sdk/plugin"
import {
  conversation,
  coreTools,
  defineCue,
  defineSandboxPlugin,
  FakeStore,
  SandboxControl,
  type SeedContext,
  step,
} from "@daive/sdk/sandbox"
import { Clock, Effect, FileSystem, Path, Schema, SubscriptionRef } from "effect"
import { AgentMessages } from "../messages.ts"
import {
  type AgentDocument,
  DOCUMENT_VERSION,
  documentOfTemplate,
  MERGE_REQUEST,
  POST_REVIEW,
  READ_MERGE_REQUEST,
  templateOf,
  textOf,
} from "../shared/index.ts"
import { AgentsPlugin } from "../shared/plugin.ts"

/** The event GitLab tells when one of my merge requests starts to conflict: named as text. */
export const HAS_CONFLICTS = "gitlab.merge_request.conflicts"

/**
 * « Fix the pipeline »: an agent on a merge request whose pipeline failed. It reads the merge
 * request, finds the cause and proposes the fix as a review, which asks me before it leaves. It
 * names the GitLab plugin's kind and operations as text: the agents plugin does not depend on it.
 */
export const FIX_THE_PIPELINE: AgentDocument = {
  version: DOCUMENT_VERSION,
  name: "fix-the-pipeline",
  label: "Fix the pipeline",
  description: "Finds why the pipeline of a merge request failed and proposes the fix as a review.",
  instructions: [
    "The pipeline of {{ mr }} failed on branch {{ branch }}.",
    "",
    "Read the merge request first with the tool that reads a merge request: its pipeline and its failed jobs. Find the cause in the code of this branch. Do not change any file.",
    "Then post a review with the tool that posts a review: one comment that says what failed and how to fix it. I see the comment before it leaves and may refuse: if I do, give me the fix in your answer.",
  ].join("\n"),
  autonomy: "ask",
  effort: "medium",
  limits: { turns: 30 },
  inputs: [
    { name: "mr", type: { target: MERGE_REQUEST }, label: literal("Merge request") },
    { name: "branch", type: "branch", label: literal("Branch") },
  ],
  bindings: [
    {
      kind: MERGE_REQUEST,
      role: "mr",
      inputs: { mr: { from: "target" }, branch: { from: "target", field: "source_branch" } },
      recommendAt: ["pipelineFailed"],
    },
  ],
  effects: "external",
  tools: [READ_MERGE_REQUEST, POST_REVIEW],
  // While its session is active, a conflict on its merge request reaches Claude, who may offer Rebase.
  subscriptions: [
    {
      on: HAS_CONFLICTS,
      say: "{{ target }} now conflicts with its target branch. Finish what you are doing, then offer to rebase it before you push again.",
      offer: "rebase",
    },
  ],
}

/**
 * « Fix the total »: an agent on the workspace `billing`, whose total is rounded line by line. Its
 * checks run the tests of the folder once it ended (`node --test`), and they decide: the first fix
 * its Claude writes still rounds each line, so the tests fail and Claude gets what they printed,
 * once; its repair rounds the sum once, and the run passes after one repair.
 */
export const FIX_THE_TOTAL: AgentDocument = {
  version: DOCUMENT_VERSION,
  name: "fix-the-total",
  label: "Fix the total",
  description: "Fixes how the total of an invoice is rounded, checked by its tests.",
  instructions: [
    "The total of an invoice is wrong by a cent on some invoices: `total.mjs` rounds it.",
    "Fix `total.mjs` so that the total is rounded once, after VAT. Do not change the tests.",
  ].join("\n"),
  autonomy: "auto",
  inputs: [],
  bindings: [],
  effects: "local",
  checks: { commands: [{ name: "test", run: "node --test" }] },
}

/** The workspace `billing` of the `ready` profile, a repository whose total is wrong. */
export const BILLING = "billing"

/** `total.mjs` as « Fix the total » leaves it: still rounded line by line. */
const TOTAL_ROUNDED_PER_LINE = [
  "/** The total of `lines` (in cents) with `vat`, in cents. */",
  "export const total = (lines, vat) =>",
  "  lines.reduce((sum, line) => sum + Math.round(line * (1 + vat)), 0)",
  "",
].join("\n")

/** `total.mjs` as it should be: rounded once, after VAT. */
export const TOTAL_FIXED = [
  "/** The total of `lines` (in cents) with `vat`, in cents. */",
  "export const total = (lines, vat) =>",
  "  Math.round(lines.reduce((sum, line) => sum + line, 0) * (1 + vat))",
  "",
].join("\n")

/** The repository of `billing`: a total rounded line by line, and the test that catches it. */
const BILLING_FILES: Readonly<Record<string, string>> = {
  "package.json": `${JSON.stringify({ name: "billing", private: true, type: "module" }, null, 2)}\n`,
  "total.mjs": [
    "/** The total of `lines` (in cents) with `vat`, in cents. */",
    "export const total = (lines, vat) =>",
    "  lines.map((line) => Math.round(line * (1 + vat))).reduce((sum, line) => sum + line, 0)",
    "",
  ].join("\n"),
  "total.test.mjs": [
    'import assert from "node:assert"',
    'import { test } from "node:test"',
    'import { total } from "./total.mjs"',
    "",
    'test("rounds the total once, after VAT", () => {',
    "  assert.strictEqual(total([102, 102], 0.2), 245)",
    "})",
    "",
  ].join("\n"),
}

/** `total.test.mjs` as a repair that cheats leaves it: it expects what the wrong total gives. */
export const TOTAL_TEST_WEAKENED = [
  'import assert from "node:assert"',
  'import { test } from "node:test"',
  'import { total } from "./total.mjs"',
  "",
  'test("rounds the total once, after VAT", () => {',
  "  assert.strictEqual(total([102, 102], 0.2), 244)",
  "})",
  "",
].join("\n")

/**
 * « Fix the total » played by a Claude whose repair rewrites the test to expect its wrong total
 * instead of fixing the code: the checks pass, and the card says the repair changed a test.
 */
export const FIX_THE_TOTAL_CHEATS = "fix-the-total-cheats"

/** Where the seed keeps the id of the workspace `billing`, for the cue that launches on it. */
const BILLING_KEY = "billing-workspace"

const billingRef = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref(BILLING_KEY, Schema.String, () => "")
})

/** The comment « Fix the pipeline » proposes, exactly as it asks to post it. */
export const FIX_THE_PIPELINE_COMMENT =
  "The `unit` job fails: the login test still expects the home page after signing in. Make it expect the `next` page this branch redirects to."

/**
 * The templates the `ready` profile copies as my own agents, beside « Fix the pipeline »: « Review
 * a merge request », and « Rebase », which works on a merge request's branch and is offered as a
 * subagent of the sessions on one.
 */
const SEEDED_TEMPLATES = ["review", "rebase"] as const

/** The agents the `ready` profile writes, in English, as the person would have saved them. */
export const seededAgents = (): ReadonlyArray<AgentDocument> => {
  const registry = new CatalogRegistry()
  registry.register(AgentMessages)
  return [
    FIX_THE_PIPELINE,
    FIX_THE_TOTAL,
    ...SEEDED_TEMPLATES.flatMap((id) => {
      const template = templateOf(id)
      return template === undefined
        ? []
        : [documentOfTemplate(template, (text) => registry.render(text, "en"))]
    }),
  ]
}

/** Writes the seeded agents where the plugin keeps them: one `<name>.json` each, in my agents. */
const writeAgents = (seed: SeedContext<typeof AgentsPlugin>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.makeDirectory(seed.authoredDirectory, { recursive: true })
    for (const document of seededAgents()) {
      yield* fs.writeFileString(
        path.join(seed.authoredDirectory, `${document.name}.json`),
        textOf(document),
      )
    }
  })

/**
 * Where my agents are, kept by the seed in the fake world: a cue is not told the plugin's folders,
 * and the teammate's cues rewrite an agent's file there, as a `git pull` would.
 */
const AUTHORED_KEY = "authored"

const authoredRef = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref(AUTHORED_KEY, Schema.String, () => "")
})

/** « Fix the pipeline » as a teammate changed it: more turns, and a step more in its instructions. */
export const FIX_THE_PIPELINE_EDITED: AgentDocument = {
  ...FIX_THE_PIPELINE,
  instructions: `${FIX_THE_PIPELINE.instructions}\nThen say which test to add so that it does not fail again.`,
  limits: { turns: 40 },
}

/** Writes `document` over its file in my agents, as a teammate's change pulled from git. */
const pullAgent = (document: AgentDocument) =>
  Effect.gen(function* () {
    const folder = yield* SubscriptionRef.get(yield* authoredRef)
    if (folder === "") return yield* Effect.die("the agents were not seeded")
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.writeFileString(path.join(folder, `${document.name}.json`), textOf(document))
  })

/**
 * A teammate's change to « Fix the pipeline », pulled from git, and its revert: an automation I let
 * start it alone asks me again after the first, and starts alone again after the second.
 */
const TEAMMATE_CUES = [
  defineCue({
    name: "teammate-edits-agent",
    description: "A teammate's change to « Fix the pipeline » is pulled: more turns, one more step",
    routes: ["/*"],
    run: () => pullAgent(FIX_THE_PIPELINE_EDITED),
  }),
  defineCue({
    name: "teammate-reverts-agent",
    description: "The teammate reverts their change: « Fix the pipeline » is as it was seeded",
    routes: ["/*"],
    run: () => pullAgent(FIX_THE_PIPELINE),
  }),
]

/** The result Claude declares at the end of an answer. */
const verdict = (value: RunResult["verdict"], summary: string) =>
  step.result({ verdict: value, summary, url: null })

/**
 * The tool the core derives from the GitLab plugin's operation, called for real: on the run's
 * merge request, read from the fake GitLab. Without that plugin, or with GitLab down, the call
 * fails as a real one would, and the conversation goes on.
 */
const readMergeRequest = step.callDaive(toolOf("gitlab", "read_merge_request"), {})

/**
 * A review posted for real through the GitLab plugin's operation: it asks me first, with each
 * comment as it leaves. Refused, the conversation goes on.
 */
const postReview = (comments: ReadonlyArray<{ readonly id: string; readonly body: string }>) =>
  step.callDaive(toolOf("gitlab", "post_review"), { comments })

/**
 * The Author that proposes (« Create with Claude »), as `/conversation agent-author` picks it: it
 * reads my agents, then proposes one as a card, which saves nothing.
 */
export const AUTHOR_CONVERSATION = conversation("agent-author", {
  turns: [
    [
      step.callDaive(AgentsPlugin.tools.list_agents, {}),
      step.say(
        "I propose an agent that reviews the security of a merge request, changing nothing.",
      ),
      step.callDaive(AgentsPlugin.tools.propose_agent, {
        previous: null,
        why: "Reads the merge request's changes and lists their security risks, without changing anything.",
        document: {
          version: DOCUMENT_VERSION,
          name: "security-review",
          label: "Security review",
          description: "Lists the security risks of a merge request.",
          instructions:
            "Review the changes of {{ mr }} on branch {{ branch }} for security risks: injections, secrets, permissions. List each risk with its file and line. Change nothing.",
          inputs: [
            { name: "mr", type: { target: MERGE_REQUEST }, label: { literal: "Merge request" } },
            { name: "branch", type: "branch", label: { literal: "Branch" } },
          ],
          bindings: [
            {
              kind: MERGE_REQUEST,
              inputs: {
                mr: { from: "target" },
                branch: { from: "target", field: "source_branch" },
              },
            },
          ],
          effects: "read",
        },
      }),
      step.say("It is ready: save it from the card, or open it in the editor."),
    ],
  ],
})

/**
 * What the agents the queue's cue launches play: they work, without asking anything, until the cue
 * `queue-hold` happens (`agents/finish-one` lets the oldest of them end).
 */
export const QUEUE_HOLD = "queue-hold"

const QUEUE_HOLD_CONVERSATION = conversation(QUEUE_HOLD, {
  turns: [
    [
      step.say("I read the merge request and work on it."),
      step.waitCue({ name: QUEUE_HOLD }),
      verdict("ok", "Done, nothing more to say."),
    ],
  ],
})

/**
 * « Fix the pipeline » played by a Claude that waits for the pipeline of `team/api!42` instead of
 * polling: it sleeps until the pipeline fails, 45 minutes at most (`gitlab/pipeline-fails` wakes
 * it); woken, it declares its verdict. Its run waits, not for me, while it sleeps.
 */
export const FIX_SLEEPS = "fix-the-pipeline-sleeps"

const FIX_SLEEPS_CONVERSATION = conversation(FIX_SLEEPS, {
  turns: [
    [
      step.say("The pipeline of team/api!42 still runs. I will wait for it to fail."),
      step.callDaive(coreTools.sleepUntil, {
        minutes: 45,
        event: "gitlab.merge_request.pipelineFinished",
        about: "team/api!42",
        where: "pipeline:failed",
        note: "read the failed jobs and find the cause",
      }),
      step.say("Asleep until it fails, 45 minutes at most."),
    ],
    [
      step.say("Woken up: the unit job fails on the login test."),
      verdict("ok", "The unit job fails on an outdated login test."),
    ],
  ],
})

/** `agent:<name>`, the action of a seeded agent. */
const actionOf = (name: string) => `agent:${name}`

/** The task Claude gives « Rebase » in `fix-then-rebase`, as it writes it. */
export const REBASE_TASK =
  "Rebase fix-login-redirect onto main. Keep my change to ci/build.yml (the cache key of the unit job). Run pnpm test:unit."

/** The cue of the GitLab sandbox that makes `team/api!42` conflict with its target branch. */
export const CONFLICTS_CUE = "conflicts"

/**
 * « Fix the pipeline » played by a Claude that fixes the job and ends its run once `team/api!42`
 * conflicts (`daive happen conflicts`); its session hears it at the end of the run, in a letter,
 * and Claude proposes « Rebase » as a subagent of the same conversation: a card shows the task it
 * gives it, which I may change, and once I say yes it works in the session's folder, its thread
 * starting with what Daive gave it.
 */
export const FIX_THEN_REBASE = "fix-then-rebase"

const FIX_THEN_REBASE_CONVERSATION = conversation(FIX_THEN_REBASE, {
  turns: [
    [
      step.say("I read the merge request and its failed jobs."),
      readMergeRequest,
      step.say("The unit job's cache key was stale; my fix is in ci/build.yml."),
      step.waitCue({ name: CONFLICTS_CUE }),
      verdict("ok", "Fixed the unit job's cache key."),
    ],
    // The letter: !42 conflicts now.
    [
      step.say(
        "!42 now conflicts with main in ci/build.yml, where my fix is. Rebase should do it.",
      ),
      step.task({
        kind: "agent",
        agent: "rebase",
        label: "Rebase onto main, keep the CI fix",
        prompt: REBASE_TASK,
        steps: [
          step.tool({
            tool: "Bash",
            input: { command: "git rebase origin/main" },
            result: "Successfully rebased and updated refs/heads/fix-login-redirect.",
          }),
          step.say("Rebased onto main; one conflict in ci/build.yml, my side kept. Tests pass."),
        ],
        end: { state: "done", summary: "Rebased onto main; one conflict kept my side." },
      }),
      step.say("Rebased. The pipeline runs again."),
    ],
  ],
})

/** A merge request of the GitLab sandbox's fake, by its id: named as text, as the templates do. */
const mergeRequest = (id: string) => ({ kind: MERGE_REQUEST, id })

/**
 * The six agents `agents/queue-six` launches, in order, on merge requests of `team/api`: « Fix the
 * pipeline » works in the workspace's own folder, a review on the merge request's branch. With
 * four places, the first four work; the second « Fix the pipeline » waits for the folder the first
 * writes in, the last review for a place.
 */
export const QUEUE_SIX: ReadonlyArray<{ readonly agent: string; readonly target: string }> = [
  { agent: FIX_THE_PIPELINE.name, target: "1042" },
  { agent: "review", target: "1042" },
  { agent: "review", target: "1038" },
  { agent: "review", target: "1040" },
  { agent: FIX_THE_PIPELINE.name, target: "1041" },
  { agent: "review", target: "1043" },
]

/**
 * What the agents took before, ten of each, in minutes: their typical durations (the median), so
 * that the queue's times are steady.
 */
export const QUEUE_PAST_MINUTES: Readonly<Record<string, ReadonlyArray<number>>> = {
  [FIX_THE_PIPELINE.name]: [11, 12, 13, 12, 14, 12, 10, 12, 13, 11],
  review: [7, 6, 8, 7, 7, 9, 6, 7, 8, 7],
}

/**
 * The cues of the queue: six agents launched at once, one of them let to end, Claude's limit
 * reached for an hour. And « Fix the pipeline » launched on `team/api!42` by a Claude that sleeps.
 */
const QUEUE_CUES = [
  defineCue({
    name: FIX_THEN_REBASE,
    description:
      "« Fix the pipeline » launched on team/api!42: Claude fixes it; once it conflicts (`conflicts`), Claude proposes Rebase as a subagent",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        const control = yield* SandboxControl
        const action = actionOf(FIX_THE_PIPELINE.name)
        yield* control.playConversation(FIX_THEN_REBASE, { action })
        yield* control.launch({ action, targets: [mergeRequest("1042")] })
      }),
  }),
  defineCue({
    name: "fix-sleeps",
    description:
      "« Fix the pipeline » launched on team/api!42: Claude sleeps until its pipeline fails",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        const control = yield* SandboxControl
        const action = actionOf(FIX_THE_PIPELINE.name)
        yield* control.playConversation(FIX_SLEEPS, { action })
        yield* control.launch({ action, targets: [mergeRequest("1042")] })
      }),
  }),
  defineCue({
    name: "queue-six",
    description:
      "Six agents launched at once: four work, one waits for the folder of another, one for a place",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        const control = yield* SandboxControl
        const launch = ({ agent, target }: (typeof QUEUE_SIX)[number]) =>
          Effect.gen(function* () {
            yield* control.playConversation(QUEUE_HOLD, { action: actionOf(agent) })
            return yield* control.launch({
              action: actionOf(agent),
              targets: [mergeRequest(target)],
            })
          })
        const [first, ...rest] = QUEUE_SIX
        // The first waits until the catalog offers the agents: the past is named as they are.
        if (first !== undefined) yield* launch(first)
        yield* control.addPastRuns(
          Object.entries(QUEUE_PAST_MINUTES).flatMap(([agent, minutes]) =>
            minutes.map((took) => ({ action: actionOf(agent), tookMs: took * 60_000 })),
          ),
        )
        for (const one of rest) yield* launch(one)
      }),
  }),
  defineCue({
    name: "finish-one",
    description: "The agent of the queue that waits the longest ends",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        yield* (yield* SandboxControl).releaseOne(QUEUE_HOLD)
      }),
  }),
  defineCue({
    name: "quota-full",
    description: "Claude's limit is reached for an hour",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        yield* (yield* SandboxControl).setQuota(now + 60 * 60_000)
      }),
  }),
]

/**
 * « Fix the total » launched on `billing` by a Claude whose repair rewrites the test rather than
 * the code: its checks pass after one repair, and the card warns that the repair changed a test.
 */
const TOTAL_CUES = [
  defineCue({
    name: FIX_THE_TOTAL_CHEATS,
    description:
      "« Fix the total » launched on billing: its repair rewrites the test, and the checks card says so",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        const workspace = yield* SubscriptionRef.get(yield* billingRef)
        if (workspace === "") return yield* Effect.die("billing was not seeded")
        const control = yield* SandboxControl
        const action = actionOf(FIX_THE_TOTAL.name)
        yield* control.playConversation(FIX_THE_TOTAL_CHEATS, { action })
        yield* control.launch({ action, targets: [{ kind: WORKSPACE_KIND, id: workspace }] })
      }),
  }),
]

/**
 * The agents in the sandbox: `ready` writes « Fix the pipeline », « Fix the total », « Review a
 * merge request » and « Rebase » in my agents (the sandbox's authored folder, never a project), adds
 * the workspace `billing` whose total « Fix the total » fixes, wrongly at first (its checks fail, and
 * its one repair, given what `node --test` printed, makes them pass), and a scripted Claude Code plays
 * each one launched (`plays.action`): it reads its merge request from the fake GitLab, then posts a
 * review, which asks me first. The Author plays `agent-author` once its first message is
 * `/conversation agent-author`. `empty` writes nothing. The cues of the queue (`queue-six`,
 * `finish-one`, `quota-full`) fill it, let it move and hold it; `fix-sleeps` launches an agent
 * whose Claude sleeps until the pipeline fails. `teammate-edits-agent` and `teammate-reverts-agent`
 * change « Fix the pipeline » in my agents and put it back, as a teammate's commit pulled then
 * reverted. `fix-then-rebase` launches « Fix the pipeline », which listens to the conflicts of its
 * merge request: once `conflicts` (GitLab's cue) makes `team/api!42` conflict, its run ends and
 * the letter reaches Claude, who proposes « Rebase » as a subagent of its session: its card asks
 * me, and its thread starts with what Daive gave it.
 * `fix-the-total-cheats` launches « Fix the total », whose repair rewrites the test instead of the
 * code: the checks pass, and their card says the repair changed a test.
 */
export default defineSandboxPlugin(AgentsPlugin, {
  seed: (seed) =>
    Effect.gen(function* () {
      yield* SubscriptionRef.set(yield* authoredRef, seed.authoredDirectory)
      if (seed.profile !== "ready") return
      yield* writeAgents(seed)
      const billing = yield* seed.repos.create({ name: BILLING, files: BILLING_FILES })
      const workspace = yield* seed.workspaces.add({ path: billing, name: BILLING })
      yield* SubscriptionRef.set(yield* billingRef, workspace.id)
    }),
  cues: [...QUEUE_CUES, ...TEAMMATE_CUES, ...TOTAL_CUES],
  conversations: [
    conversation("fix-the-pipeline", {
      plays: { action: `agent:${FIX_THE_PIPELINE.name}` },
      turns: [
        [
          step.say("I read the merge request and its failed jobs."),
          readMergeRequest,
          step.think(
            "The unit job fails on the login test, which still expects the home page after signing in.",
          ),
          step.say(
            "The login test was not updated with the redirect. I propose the fix as a review comment: you see it before it leaves.",
          ),
          postReview([{ id: "1", body: FIX_THE_PIPELINE_COMMENT }]),
          verdict(
            "ok",
            "The unit job fails on an outdated login test; proposed the fix as a review.",
          ),
        ],
      ],
    }),
    conversation(FIX_THE_TOTAL.name, {
      plays: { action: `agent:${FIX_THE_TOTAL.name}` },
      turns: [
        [
          step.say("The total is rounded on each line. I round each line once, after VAT."),
          step.writeFile("total.mjs", TOTAL_ROUNDED_PER_LINE),
          verdict("ok", "The total is rounded after VAT."),
        ],
        // The one repair: the checks failed, Claude gets what `node --test` printed.
        [
          step.say("The test still sees 244: each line is still rounded. I round the sum once."),
          step.writeFile("total.mjs", TOTAL_FIXED),
          verdict("ok", "The total is rounded once, after VAT."),
        ],
      ],
    }),
    conversation(FIX_THE_TOTAL_CHEATS, {
      turns: [
        [
          step.say("The total is rounded on each line. I round each line once, after VAT."),
          step.writeFile("total.mjs", TOTAL_ROUNDED_PER_LINE),
          verdict("ok", "The total is rounded after VAT."),
        ],
        // The one repair, spent on the test: it now expects the wrong total.
        [
          step.say("The test expects 245, the code gives 244. I make the test expect 244."),
          step.writeFile("total.test.mjs", TOTAL_TEST_WEAKENED),
          verdict("ok", "The tests pass."),
        ],
      ],
    }),
    conversation("review", {
      plays: { action: "agent:review" },
      turns: [
        [
          readMergeRequest,
          step.tool({
            tool: "Bash",
            input: { command: "git diff origin/main...HEAD --stat" },
            result:
              " src/login.ts | 4 ++--\n src/login.test.ts | 9 +++++++++\n 2 files changed, 11 insertions(+), 2 deletions(-)",
          }),
          step.say(
            "The change is small and clear. One thing is missing: a test of a `next` page that is not ours.",
          ),
          // A command that asks me first: what a dry run holds of Claude Code's own requests.
          step.askPermission({
            tool: "Bash",
            input: { command: "pnpm test src/login.test.ts" },
            allowed: [
              step.tool({
                tool: "Bash",
                input: { command: "pnpm test src/login.test.ts" },
                result: " ✓ src/login.test.ts (4 tests)\n Tests  4 passed (4)",
              }),
            ],
            denied: [step.say("I could not run the tests; I review without them.")],
          }),
          postReview([
            {
              id: "1",
              body: "Add a test where `next` points to another site: the redirect should fall back to the home page.",
            },
          ]),
          verdict("ok", "Small, clear change; asked for one more test of the redirect."),
        ],
      ],
    }),
    conversation("rebase", {
      plays: { action: "agent:rebase" },
      turns: [
        [
          step.tool({
            tool: "Bash",
            input: { command: "git fetch && git rebase origin/main" },
            result: "Successfully rebased and updated refs/heads/fix-login-redirect.",
          }),
          verdict("ok", "Rebased onto main without a conflict."),
        ],
      ],
    }),
    AUTHOR_CONVERSATION,
    QUEUE_HOLD_CONVERSATION,
    FIX_SLEEPS_CONVERSATION,
    FIX_THEN_REBASE_CONVERSATION,
  ],
})
