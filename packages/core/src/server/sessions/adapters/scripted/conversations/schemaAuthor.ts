import { conversation, step } from "@daive/sdk/sandbox"

/** What my first message starts with for the author to play: the editor's own first suggestion. */
export const SCHEMA_REQUEST = "A finding of a code review"

const FINDING = {
  version: 1,
  name: "review_finding",
  label: "Review finding",
  description: "One problem found in a code review.",
  schema: {
    type: "object",
    properties: {
      file: { type: "string", format: "path", description: "The file it is in, from the root" },
      line: { type: "integer" },
      severity: { type: "string", enum: ["minor", "major", "blocking"] },
      message: { type: "string", format: "markdown", description: "What is wrong, and why" },
    },
    required: ["file", "severity", "message"],
  },
}

/**
 * Claude writing a new schema with me, docked beside its editor: asked for a finding of a review,
 * it checks its draft, writes it and checks it again. I save it.
 */
export const schemaAuthor = conversation("schema-author", {
  plays: { origin: { plugin: "core", kind: "schema" }, firstMessage: SCHEMA_REQUEST },
  turns: [
    [
      step.callDaive({ _tag: "ToolRef", fullName: "core_check_schema" }, {}),
      step.writeFile("schema.json", `${JSON.stringify(FINDING, null, 2)}\n`),
      step.callDaive({ _tag: "ToolRef", fullName: "core_check_schema" }, {}),
      step.say(
        "Here it is: the file, its line when there is one, how serious it is, and what is wrong. I required all but the line.",
      ),
    ],
  ],
})
