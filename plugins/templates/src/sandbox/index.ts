import { defineSandboxPlugin } from "@daive/sdk/sandbox"
import { Effect } from "effect"
import { TemplatesPlugin } from "../shared/plugin.ts"
import { SHOW_TEMPLATE, TEMPLATE_AUTHOR } from "./conversations.ts"
import { seedTemplates } from "./seed.ts"

export * from "./conversations.ts"
export * from "./seed.ts"

/**
 * What the sandbox plays for Templates: a board and a report from the examples, one whose data a
 * script of the team gives, one that does not compile, Claude writing one with me, and a
 * conversation where Claude shows two.
 */
export default defineSandboxPlugin(TemplatesPlugin, {
  seed: (seed) => (seed.profile === "ready" ? seedTemplates(seed) : Effect.void),
  conversations: [SHOW_TEMPLATE, TEMPLATE_AUTHOR],
})
