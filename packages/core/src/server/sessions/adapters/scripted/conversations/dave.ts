import { conversation, step } from "@daive/sdk/sandbox"

/** What my first message starts with for Dave to play: one of its own suggestions. */
export const DAVE_REQUEST = "What do I have in my Daive"

const REVIEWERS = {
  version: 1,
  name: "reviewers",
  description: "How many people review a change before it is merged.",
  type: "number",
  value: 2,
}

const tool = (name: string) => ({ _tag: "ToolRef", fullName: `core_dave_${name}` }) as const

/**
 * Dave, asked what I have: it reads the kinds of things I can make and those I made, then, asked
 * for more, writes a variable in the project's folder and checks it. I still approve its value.
 */
export const dave = conversation("dave", {
  plays: { origin: { plugin: "core", kind: "dave" }, firstMessage: DAVE_REQUEST },
  turns: [
    [
      step.callDaive(tool("guide"), {}),
      step.callDaive(tool("list"), {}),
      step.say(
        "I looked at everything you made here. Do you want a variable for how many people review a change? Your scripts and your workflows could all read it.",
      ),
    ],
    [
      step.callDaive(tool("guide"), { kind: "core.variable" }),
      step.writeFile(
        "../authored/variables/reviewers.json",
        `${JSON.stringify(REVIEWERS, null, 2)}\n`,
      ),
      step.callDaive(tool("check"), { kind: "core.variable", name: REVIEWERS.name }),
      step.say(
        "Done: [reviewers](#/variables/v/reviewers) is 2. You still approve its value on its page.",
      ),
    ],
  ],
})
