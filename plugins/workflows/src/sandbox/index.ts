import { conversation, defineSandboxPlugin, step } from "@daive/sdk/sandbox"
import { printDocument, type WorkflowDocument } from "../shared/document.ts"
import { WorkflowsPlugin } from "../shared/plugin.ts"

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

/**
 * The workflows in the sandbox: Claude docked beside the bench writes « Review, then ask me »
 * (`workflow-author`).
 */
export default defineSandboxPlugin(WorkflowsPlugin, {
  conversations: [AUTHOR_CONVERSATION],
})
