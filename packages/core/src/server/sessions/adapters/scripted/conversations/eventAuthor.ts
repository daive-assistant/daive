import { conversation, step } from "@daive/sdk/sandbox"

/** What my first message starts with for the author to play: the editor's own first suggestion. */
export const EVENT_REQUEST = "A build that ended"

const BUILD = {
  version: 1,
  name: "build_finished",
  label: "Build finished",
  description: "A build of the project ended, well or not.",
  data: {
    type: "object",
    properties: {
      branch: { type: "string", format: "branch", description: "The branch that was built" },
      status: { type: "string", enum: ["passed", "failed"], description: "How it ended" },
      failures: { type: "integer", description: "How many tests failed" },
    },
    required: ["branch", "status"],
  },
}

/**
 * Claude writing a new event with me, docked beside its editor: asked for a build that ended, it
 * checks its draft, writes it and checks it again. I save it.
 */
export const eventAuthor = conversation("event-author", {
  plays: { origin: { plugin: "core", kind: "event" }, firstMessage: EVENT_REQUEST },
  turns: [
    [
      step.callDaive({ _tag: "ToolRef", fullName: "core_check_event" }, {}),
      step.writeFile("event.json", `${JSON.stringify(BUILD, null, 2)}\n`),
      step.callDaive({ _tag: "ToolRef", fullName: "core_check_event" }, {}),
      step.say(
        "Here it is: the branch, how the build ended, and how many tests failed. An automation can start on the failed ones only.",
      ),
    ],
  ],
})
