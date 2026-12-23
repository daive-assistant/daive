import type { RunResult, TargetRef } from "@daive/sdk/contracts"
import { toolOf } from "@daive/sdk/plugin"
import {
  conversation,
  defineCue,
  defineSandboxPlugin,
  SandboxControl,
  step,
} from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path } from "effect"
import { printDocument, type WorkflowDocument } from "../shared/document.ts"
import { WorkflowsPlugin } from "../shared/plugin.ts"
import {
  FIX_ACTION,
  FIX_UNTIL_GREEN,
  MERGE_REQUEST_KIND,
  REVIEW_ACTION,
  THREE_REVIEWERS,
} from "../shared/templates.ts"

/** The file Claude writes in a draft's folder. */
const DRAFT_FILE = "workflow.json"

/** « Review, then ask me », as Claude writes it with me in a draft, in two answers. */
export const REVIEW_THEN_ASK: WorkflowDocument = {
  version: 1,
  label: "Review, then ask me",
  bindings: [{ kind: "gitlab.merge_request" }],
  steps: [{ id: "review", kind: "action", action: "agent:review" }],
}

/** The same, once Claude added the question after the review: only that card is new. */
export const REVIEW_THEN_ASK_MORE: WorkflowDocument = {
  ...REVIEW_THEN_ASK,
  steps: [
    ...REVIEW_THEN_ASK.steps,
    {
      id: "confirm",
      kind: "ask",
      question: "Is the review right?",
      choices: [
        { name: "yes", label: "Yes" },
        { name: "no", label: "No" },
      ],
    },
  ],
}

/**
 * Claude writing a workflow with me, docked beside the bench, as every session of the workflows'
 * Author plays it in the sandbox. First answer: it checks the draft (empty), finds the review
 * agent, writes a first step and checks again. Second answer: it reads what the review gave in my
 * last try (nothing yet), adds a question after it, reads what that step may refer to, and checks
 * again. It launches nothing: I try each step from the bench.
 */
export const AUTHOR_CONVERSATION = conversation("workflow-author", {
  plays: { origin: { plugin: "workflows", kind: "author" } },
  turns: [
    [
      step.callDaive(WorkflowsPlugin.tools.check_workflow, {}),
      step.callDaive(WorkflowsPlugin.tools.find_actions, { query: "review" }),
      step.say("I start with the review of the merge request."),
      step.writeFile(DRAFT_FILE, printDocument(REVIEW_THEN_ASK)),
      step.callDaive(WorkflowsPlugin.tools.check_workflow, {}),
      step.say("Try it with Run to here: I write the next step from what it gives."),
    ],
    [
      step.callDaive(WorkflowsPlugin.tools.read_last_try, { step: "review" }),
      step.writeFile(DRAFT_FILE, printDocument(REVIEW_THEN_ASK_MORE)),
      step.callDaive(WorkflowsPlugin.tools.find_references, { step: "confirm" }),
      step.callDaive(WorkflowsPlugin.tools.check_workflow, {}),
      step.say("I added a question after the review: it asks you whether the review is right."),
    ],
  ],
})

// ——— The agents the workflows call ———

/** `team/api!42` of the GitLab sandbox's fake, by its id: named as text, as the templates do. */
export const MERGE_REQUEST_42: TargetRef = { kind: MERGE_REQUEST_KIND, id: "1042" }

/** A finding of a review, as GitLab's `post_review` takes it: one comment at its file and line. */
const FINDING = {
  record: { id: "string", body: "markdown", file: "path", line: "number" },
  required: ["id", "body"],
} as const

/** The merge request an agent works on, and its branch, both taken from it. */
const ON_MERGE_REQUEST = {
  inputs: [
    { name: "mr", type: { target: MERGE_REQUEST_KIND }, label: { literal: "Merge request" } },
    { name: "branch", type: "branch", label: { literal: "Branch" } },
  ],
  bindings: [
    {
      kind: MERGE_REQUEST_KIND,
      role: "mr",
      inputs: { mr: { from: "target" }, branch: { from: "target", field: "source_branch" } },
    },
  ],
} as const

const FOCUS = {
  name: "focus",
  type: "string",
  label: { literal: "What to look at" },
  required: false,
} as const

/**
 * « Review for correctness », an agent the `ready` profile writes as mine: it gives its `findings`
 * and a `report` rather than posting them, so that what follows takes them. The agents plugin's own
 * « Review a merge request » posts by itself and gives nothing: the workflows bring this one, as an
 * agent file of the person's, and never change the agents plugin. Written as the agents plugin
 * reads it (its `version: 1` file).
 */
export const REVIEW_FOR_CORRECTNESS = {
  version: 1,
  name: "review-for-correctness",
  label: "Review for correctness",
  description: "Reviews a merge request for bugs and gives what it finds, posting nothing.",
  instructions: [
    "Review the changes of {{ mr }} on branch {{ branch }} against its target branch: bugs, missing tests, anything that would surprise a maintainer. Look first at: {{ focus }}.",
    "Read it first with the tool that reads a merge request. Do not change any file and post nothing.",
    "Give each finding in `findings`, with its file and line, and a short report in `report`.",
  ].join("\n"),
  effort: "high",
  inputs: [...ON_MERGE_REQUEST.inputs, FOCUS],
  outputs: [
    {
      name: "findings",
      type: { list: FINDING },
      label: { literal: "Findings" },
      description: "Each thing the review found: an id, what to change, and its file and line.",
    },
    {
      name: "report",
      type: "markdown",
      label: { literal: "Report" },
      description: "The review in a few lines: what is good, what must change.",
    },
  ],
  output: { form: "fields" },
  bindings: ON_MERGE_REQUEST.bindings,
  placement: { _tag: "TargetBranch" },
  effects: "read",
  tools: ["gitlab.read_merge_request"],
}

/** « Fix the findings », an agent the `ready` profile writes as mine: it fixes what a review found. */
export const FIX_THE_FINDINGS = {
  version: 1,
  name: "fix-findings",
  label: "Fix the findings",
  description: "Fixes what a review of a merge request found, on its branch.",
  instructions: [
    "A review of {{ mr }} found these things to change on branch {{ branch }}:",
    "{{ findings }}",
    "",
    "Fix each one, run the tests, then commit and push on this branch. Look first at: {{ focus }}.",
  ].join("\n"),
  inputs: [
    ...ON_MERGE_REQUEST.inputs,
    {
      name: "findings",
      type: { list: FINDING },
      label: { literal: "Findings" },
    },
    FOCUS,
  ],
  bindings: ON_MERGE_REQUEST.bindings,
  placement: { _tag: "TargetBranch" },
  effects: "external",
}

/** What « Review for correctness » finds on `team/api!42`: four things, at their file and line. */
export const FOUR_FINDINGS = [
  {
    id: "1",
    body: "`next` is followed as given: a link to another site signs me in, then sends me there. Keep only paths of this site.",
    file: "src/login.ts",
    line: 18,
  },
  {
    id: "2",
    body: "No test covers a `next` that points to another site.",
    file: "src/login.test.ts",
    line: 42,
  },
  {
    id: "3",
    body: "The redirect is read twice from the query: read it once.",
    file: "src/login.ts",
    line: 24,
  },
  {
    id: "4",
    body: "The error of a failed sign-in is swallowed: log it before showing the form again.",
    file: "src/login.ts",
    line: 31,
  },
] as const

const REVIEW_REPORT =
  "The redirect after signing in works, but it trusts `next` as given. Four things to change: one security problem, a missing test, and two small ones."

/** The result Claude declares at the end of an answer, with the outputs of its agent. */
const verdict = (value: RunResult["verdict"], summary: string, data?: Record<string, unknown>) =>
  step.result({ verdict: value, summary, url: null, ...(data === undefined ? {} : { data }) })

/** The tool the core derives from GitLab's operation, called for real on the run's merge request. */
const readMergeRequest = step.callDaive(toolOf("gitlab", "read_merge_request"), {})

/** « Review for correctness » played by a Claude that finds four things on `team/api!42`. */
export const REVIEW_FINDINGS = conversation("review-for-correctness", {
  plays: { action: REVIEW_ACTION },
  turns: [
    [
      readMergeRequest,
      step.tool({
        tool: "Bash",
        input: { command: "git diff origin/main...HEAD --stat" },
        result:
          " src/login.ts | 14 ++++++++++----\n src/login.test.ts | 9 +++++++++\n 2 files changed, 19 insertions(+), 4 deletions(-)",
      }),
      step.say(
        "Four things to change, one of them a security problem: `next` is trusted as given.",
      ),
      verdict("ok", "Four findings: one security problem, a missing test, two small ones.", {
        findings: FOUR_FINDINGS,
        report: REVIEW_REPORT,
      }),
    ],
  ],
})

/** « Fix the findings » played by a Claude that fixes the four, changing nothing it was not told. */
export const FIX_FINDINGS = conversation("fix-findings", {
  plays: { action: FIX_ACTION },
  turns: [
    [
      step.say("I keep only paths of this site in `next`, read it once, and log the error."),
      step.tool({
        tool: "Bash",
        input: { command: "pnpm test src/login.test.ts" },
        result: " ✓ src/login.test.ts (5 tests)\n Tests  5 passed (5)",
      }),
      verdict("ok", "Fixed the four findings; the login tests pass."),
    ],
  ],
})

/** The agent whose session a workflow goes on in: I write it, no seed has it. */
export const GRILL_ACTION = "agent:grill-specification"

/** A specification written, then revised in the same session: a version per message. */
export const GRILL_SPECIFICATION = conversation("grill-specification", {
  plays: { action: GRILL_ACTION },
  turns: ["First version", "Second version", "Third version"].map((specification) => [
    step.say(`${specification} of the specification.`),
    verdict("ok", `${specification}.`, { specification }),
  ]),
})

/** The cue that lets the reviews `workflow-cut` left working end. */
const REVIEWS_FINISH = defineCue({
  name: "reviews-finish",
  description: "The reviews that workflow-cut left working end, each with its four findings",
  routes: ["/*"],
  run: () => Effect.void,
})

/** A review that works until `reviews-finish`: what a restart finds still at work. */
export const REVIEW_HELD = conversation("review-held", {
  turns: [
    [
      readMergeRequest,
      step.say("I read the changes, file by file."),
      step.waitCue(REVIEWS_FINISH),
      verdict("ok", "Four findings.", { findings: FOUR_FINDINGS, report: REVIEW_REPORT }),
    ],
  ],
})

// ——— The cues ———

/** A workflow that asks me once its review is done: what `workflow-question` writes as mine. */
export const REVIEW_THEN_QUESTION: WorkflowDocument = {
  version: 1,
  label: "Review, then ask me",
  description: "A review, then a question before anything changes.",
  bindings: [{ kind: MERGE_REQUEST_KIND }],
  steps: [
    { id: "review", kind: "action", action: REVIEW_ACTION },
    {
      id: "fix-now",
      kind: "ask",
      question: "Fix what the review found now?",
      show: "{{ review.report }}",
      choices: [
        { name: "fix", label: "Fix it now" },
        { name: "later", label: "Later" },
      ],
    },
  ],
}

/** Its name, the file's. */
export const REVIEW_THEN_QUESTION_NAME = "review-then-ask"

/** `workflow:<name>`, the action of my workflow `name`. */
const workflowAction = (name: string) => `workflow:${name}`

const CUES = [
  defineCue({
    name: "review-done",
    description:
      "« Review for correctness » launched on team/api!42, and ended with four findings when it gives the hand back, for Then",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        const control = yield* SandboxControl
        yield* control.playConversation(REVIEW_FINDINGS.id, { action: REVIEW_ACTION })
        const run = yield* control.launch({ action: REVIEW_ACTION, targets: [MERGE_REQUEST_42] })
        yield* control.ended(run)
      }),
  }),
  defineCue({
    name: "workflow-question",
    description:
      "« Review, then ask me » written as mine and launched on team/api!42: once the review ends, it asks me",
    routes: ["/*"],
    run: (_: unknown, cue) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        yield* fs.makeDirectory(cue.authoredDirectory, { recursive: true })
        yield* fs.writeFileString(
          path.join(cue.authoredDirectory, `${REVIEW_THEN_QUESTION_NAME}.json`),
          printDocument(REVIEW_THEN_QUESTION),
        )
        yield* (yield* SandboxControl).launch({
          action: workflowAction(REVIEW_THEN_QUESTION_NAME),
          targets: [MERGE_REQUEST_42],
        })
      }),
  }),
  defineCue({
    name: "workflow-cut",
    description:
      "« Three reviewers » launched on team/api!42, its three reviews still at work: restart the sandbox, and it asks once about the three steps cut, on its own",
    routes: ["/*"],
    run: () =>
      Effect.gen(function* () {
        const control = yield* SandboxControl
        for (let index = 0; index < 3; index++) {
          yield* control.playConversation(REVIEW_HELD.id, { action: REVIEW_ACTION })
        }
        yield* control.launch({
          action: workflowAction("three-reviewers"),
          targets: [MERGE_REQUEST_42],
        })
      }),
  }),
  REVIEWS_FINISH,
]

/** The workflows the `ready` profile writes as mine: the two of the templates. */
export const SEEDED_WORKFLOWS: ReadonlyArray<{
  readonly name: string
  readonly document: WorkflowDocument
}> = [
  { name: "three-reviewers", document: THREE_REVIEWERS },
  { name: "fix-until-green", document: FIX_UNTIL_GREEN },
]

/**
 * The workflows in the sandbox. `ready` writes « Three reviewers » and « Review, then fix until
 * green » in my workflows (the sandbox's authored folder, never a project), and the two agents they
 * call, « Review for correctness » and « Fix the findings », in my agents beside them (the agents
 * plugin's folder of the same home: a seed is told its own folder alone). `empty` writes nothing.
 * The cue `review-done` launches the review of `team/api!42` and gives its hand back once it ended
 * with four findings, so that `Then` is tried at once; `workflow-question` writes « Review, then ask me » and launches it,
 * and its question waits for me once the review ends; `workflow-cut` launches « Three reviewers »
 * with its three reviews held at work (`reviews-finish` lets them end): a restart of the sandbox
 * on its home cuts them, and the workflow, which waited on them, is reattached and asks once
 * about the three. Claude docked beside the bench writes « Review, then ask me »
 * (`workflow-author`).
 */
export default defineSandboxPlugin(WorkflowsPlugin, {
  seed: (seed) =>
    Effect.gen(function* () {
      if (seed.profile !== "ready") return
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      yield* fs.makeDirectory(seed.authoredDirectory, { recursive: true })
      for (const { name, document } of SEEDED_WORKFLOWS) {
        yield* fs.writeFileString(
          path.join(seed.authoredDirectory, `${name}.json`),
          printDocument(document),
        )
      }
      const agents = path.join(path.dirname(seed.authoredDirectory), "agents")
      yield* fs.makeDirectory(agents, { recursive: true })
      for (const agent of [REVIEW_FOR_CORRECTNESS, FIX_THE_FINDINGS]) {
        yield* fs.writeFileString(
          path.join(agents, `${agent.name}.json`),
          `${JSON.stringify(agent, null, 2)}\n`,
        )
      }
    }),
  cues: CUES,
  conversations: [
    AUTHOR_CONVERSATION,
    REVIEW_FINDINGS,
    FIX_FINDINGS,
    GRILL_SPECIFICATION,
    REVIEW_HELD,
  ],
})
