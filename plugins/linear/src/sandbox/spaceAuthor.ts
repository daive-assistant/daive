import { conversation, step } from "@daive/sdk/sandbox"

/** What my first message starts with for it to play: the assistant's own first suggestion. */
export const SPACE_REQUEST = "Follow a project"

const EXPORTS = {
  version: 1,
  name: "Exports",
  note: "Ship the exports before the end of the month. Ask before any migration.",
  follows: [
    {
      _tag: "Group",
      kind: "linear.issue",
      group: "project-exports",
      label: "Exports",
      only: "all",
    },
  ],
  message: "Read the space, then tell me what is ready to start and what waits for me.",
  suggested: ["script:summarize"],
}

/**
 * Claude preparing a space of the Focus mode with me, beside its form: it finds the project, writes
 * the draft and checks what it would hold. I create the space.
 */
export const spaceAuthor = conversation("space-author", {
  plays: { origin: { plugin: "core", kind: "space-author" }, firstMessage: SPACE_REQUEST },
  turns: [
    [
      step.callDaive(
        { _tag: "ToolRef", fullName: "core_find_follows" },
        { query: "exports project" },
      ),
      step.writeFile("space.json", `${JSON.stringify(EXPORTS, null, 2)}\n`),
      step.callDaive({ _tag: "ToolRef", fullName: "core_check_space" }, {}),
      step.say(
        "The space follows the project Exports, with the merge requests linked to its issues. I wrote a first message for Buddy: change it, or empty it. I suggest one action it could start alone, « Summarize », which only reads: I leave it unticked, you decide.",
      ),
    ],
  ],
})
