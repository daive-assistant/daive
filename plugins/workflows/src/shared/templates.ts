import type { Text } from "@daive/sdk/i18n"
import { WorkflowsMessages } from "../messages.ts"
import type { WorkflowDocument } from "./document.ts"

/** A workflow to start a bench from (`New ▾`): its words, and the document it gives. */
export interface WorkflowTemplate {
  readonly id: string
  readonly label: Text
  readonly description: Text
  readonly document: WorkflowDocument
}

/** The kind of target the templates start from: a merge request of the GitLab plugin, as text. */
export const MERGE_REQUEST_KIND = "gitlab.merge_request"

/**
 * The agent the templates review with: « Review for correctness », which gives its `findings` (and
 * a `report`) rather than posting them. Named as text: the plugin does not depend on the agents.
 */
export const REVIEW_ACTION = "agent:review-for-correctness"

/** The agent the templates fix with: « Fix the findings », which takes the review's `findings`. */
export const FIX_ACTION = "agent:fix-findings"

/** GitLab's function that posts a review: a write, which asks me every time. */
export const POST_REVIEW_FUNCTION = "gitlab.post_review"

/** Three reviews of a merge request at once, each on what it looks at. */
export const THREE_REVIEWERS: WorkflowDocument = {
  version: 1,
  label: "Three reviewers",
  description: "Three reviews of the merge request side by side: security, tests and clarity.",
  bindings: [{ kind: MERGE_REQUEST_KIND }],
  steps: [
    {
      id: "reviews",
      kind: "parallel",
      branches: [
        {
          label: "Security",
          steps: [
            {
              id: "security",
              kind: "action",
              action: REVIEW_ACTION,
              inputs: { focus: "security" },
            },
          ],
        },
        {
          label: "Tests",
          steps: [
            { id: "tests", kind: "action", action: REVIEW_ACTION, inputs: { focus: "tests" } },
          ],
        },
        {
          label: "Clarity",
          steps: [
            { id: "clarity", kind: "action", action: REVIEW_ACTION, inputs: { focus: "clarity" } },
          ],
        },
      ],
    },
  ],
}

/**
 * A review, then fixes until the pipeline of the fix passes (an old pipeline that finishes during
 * « Fix » is not it), three turns at most, then the review's comments, after my yes.
 */
export const FIX_UNTIL_GREEN: WorkflowDocument = {
  version: 1,
  label: "Review, then fix until green",
  description: "A review, fixes until the pipeline passes, then the comments after my yes.",
  inputs: [{ name: "focus", type: "string", label: { literal: "What to look at" } }],
  bindings: [{ kind: MERGE_REQUEST_KIND }],
  budget: 10,
  steps: [
    { id: "review", kind: "action", action: REVIEW_ACTION, inputs: { focus: "{{ input.focus }}" } },
    {
      id: "green",
      kind: "repeat",
      until: "ci.pipeline:success",
      upTo: 3,
      steps: [
        {
          id: "fix",
          kind: "action",
          action: FIX_ACTION,
          inputs: { findings: "{{ review.findings }}", focus: "{{ input.focus }}" },
        },
        {
          id: "ci",
          kind: "wait",
          until: "target.pipeline:success OR target.pipeline:failed",
          fresh: { field: "pipeline_sha", since: "fix" },
          upTo: "2 hours",
        },
      ],
    },
    {
      id: "post",
      kind: "function",
      function: POST_REVIEW_FUNCTION,
      inputs: { comments: "{{ review.findings }}" },
    },
  ],
  outputs: { posted: "{{ post.posted }}" },
}

/** The templates `New ▾` offers, in order. */
export const TEMPLATES: ReadonlyArray<WorkflowTemplate> = [
  {
    id: "three-reviewers",
    label: WorkflowsMessages.text("template.threeReviewers.label"),
    description: WorkflowsMessages.text("template.threeReviewers.description"),
    document: THREE_REVIEWERS,
  },
  {
    id: "fix-until-green",
    label: WorkflowsMessages.text("template.fixUntilGreen.label"),
    description: WorkflowsMessages.text("template.fixUntilGreen.description"),
    document: FIX_UNTIL_GREEN,
  },
]

/** The template `id`; `undefined` when there is none. */
export const templateOf = (id: string): WorkflowTemplate | undefined =>
  TEMPLATES.find((one) => one.id === id)
