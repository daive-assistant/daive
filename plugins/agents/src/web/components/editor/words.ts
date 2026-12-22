import type { SectionId, StepId } from "../../model/editor.ts"

/** The title of each step of the editor. */
export const STEP_TITLES = {
  identity: "section.identity",
  launch: "step.launch",
  instructions: "section.instructions",
  result: "section.result",
  session: "step.session",
  rights: "step.rights",
  review: "step.review",
} as const satisfies Record<StepId, string>

/** The line under the title of each step. */
export const STEP_DESCRIPTIONS = {
  identity: "section.identityDescription",
  launch: "step.launchDescription",
  instructions: "section.instructionsDescription",
  result: "step.resultDescription",
  session: "step.sessionDescription",
  rights: "step.rightsDescription",
  review: "step.reviewDescription",
} as const satisfies Record<StepId, string>

/** The title of each section of the editor, a key of the plugin's catalog. */
export const SECTION_TITLES = {
  identity: "section.identity",
  inputs: "section.inputs",
  targets: "section.targets",
  recommend: "section.recommend",
  placement: "section.placement",
  instructions: "section.instructions",
  output: "section.output",
  checks: "section.checks",
  events: "section.events",
  model: "section.model",
  autonomy: "section.autonomy",
  tools: "section.tools",
  limits: "section.limitsResult",
} as const satisfies Record<SectionId, string>

/** The line under each section's title. */
export const SECTION_DESCRIPTIONS = {
  identity: "section.identityDescription",
  inputs: "section.inputsDescription",
  targets: "section.targetsDescription",
  recommend: "section.recommendDescription",
  placement: "section.placementDescription",
  instructions: "section.instructionsDescription",
  output: "section.outputDescription",
  checks: "section.checksDescription",
  events: "section.eventsDescription",
  model: "section.modelDescription",
  autonomy: "section.autonomyDescription",
  tools: "section.toolsDescription",
  limits: "section.limitsDescription",
} as const satisfies Record<SectionId, string>

/** The bullets of each section's help (`docs.<section>.<n>`), in order. */
export const SECTION_DOCS = {
  identity: ["docs.identity.1", "docs.identity.2", "docs.identity.3"],
  inputs: ["docs.inputs.1", "docs.inputs.2", "docs.inputs.3"],
  targets: ["docs.targets.1", "docs.targets.2", "docs.targets.3"],
  recommend: ["docs.recommend.1", "docs.recommend.2"],
  placement: ["docs.placement.1", "docs.placement.2"],
  instructions: ["docs.instructions.1", "docs.instructions.2"],
  output: ["docs.output.1"],
  checks: ["docs.checks.1", "docs.checks.2", "docs.checks.3"],
  events: ["docs.events.1", "docs.events.2"],
  model: ["docs.model.1", "docs.model.2"],
  autonomy: ["docs.autonomy.1", "docs.autonomy.2", "docs.autonomy.3", "docs.autonomy.4"],
  tools: ["docs.tools.1", "docs.tools.2"],
  limits: ["docs.limits.1", "docs.limits.2"],
} as const satisfies Record<SectionId, ReadonlyArray<string>>
