import { conversation, step } from "@daive/sdk/sandbox"
import { exampleFiles } from "../shared/examples.ts"
import { TemplatesPlugin } from "../shared/plugin.ts"
import { DESCRIPTION, KINDS, REPORT } from "./seed.ts"

/** What Claude found, as the template « Report » takes it. */
export const FOUND = {
  summary:
    "Two things to fix before it merges: the total ignores the currency, and a test is skipped.",
  findings: [
    {
      title: "The total adds amounts of different currencies",
      detail: "A cart in euros and dollars is summed as one number.",
      severity: "blocking",
      where: "src/total.ts:42",
    },
    {
      title: "A skipped test hides the failure",
      detail: "The case with two currencies is skipped since the last change.",
      severity: "important",
      where: "test/total.test.ts:18",
    },
    { title: "Two names for the same thing", severity: "minor", where: "src/cart.ts:7" },
  ],
  next: ["Convert before adding", "Turn the test back on"],
} as const

/**
 * Claude shows three templates in a conversation (`/conversation show-template`): a report with what
 * it found, one whose data a script of mine gives, run at once, then a text in Markdown.
 */
export const SHOW_TEMPLATE = conversation("show-template", {
  turns: [
    [
      step.say("I look at the templates you have for this."),
      step.callDaive(TemplatesPlugin.tools.list, {}),
      step.callDaive(TemplatesPlugin.tools.render, {
        name: REPORT,
        inputs: { title: "Review of the checkout" },
        data: FOUND,
      }),
      step.say("And what Daive can work on here, read by your script:"),
      step.callDaive(TemplatesPlugin.tools.render, { name: KINDS }),
      step.say("Last, the description to put on the merge request:"),
      step.callDaive(TemplatesPlugin.tools.render, {
        name: DESCRIPTION,
        inputs: {
          summary: "The total converts each amount before it adds them.",
          features: [
            { name: "Two currencies", checked: true },
            { name: "Three currencies", checked: false },
          ],
        },
      }),
      step.say("The two views and the text stay in this conversation."),
    ],
  ],
})

/** Claude writing a text with me: « The description… » as the first words of « Create with Claude ». */
export const MARKDOWN_AUTHOR = conversation("template-markdown-author", {
  plays: { origin: { plugin: "templates", kind: "author" }, firstMessage: "The description" },
  turns: [
    [
      step.say("A text with a checkbox per feature and a table of the variables, and two samples."),
      ...exampleFiles("description").map((file) => step.writeFile(file.path, file.content)),
      step.callDaive(TemplatesPlugin.tools.check, {}),
      step.say("It reads: the preview shows the sample with everything. Say what to change."),
    ],
  ],
})

/** Claude writing a template with me, as every session of the author plays it in the sandbox. */
export const TEMPLATE_AUTHOR = conversation("template-author", {
  plays: { origin: { plugin: "templates", kind: "author" } },
  turns: [
    [
      step.say("Numbers side by side read well here: I start with them, and two samples."),
      ...exampleFiles("stat").map((file) => step.writeFile(file.path, file.content)),
      step.callDaive(TemplatesPlugin.tools.check, {}),
      step.say("It compiles: the preview shows the sample of a week. Say what to change."),
    ],
  ],
})
