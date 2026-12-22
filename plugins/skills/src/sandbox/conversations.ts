import { conversation, step } from "@daive/sdk/sandbox"
import { REVIEW_CHANGES, skillFile } from "./seed.ts"

/** What Claude writes in `skills-author`: a skill of mine, `standup-notes`. */
export const STANDUP_NOTES = skillFile(
  [
    "name: standup-notes",
    "description: Writes my standup notes from yesterday's commits. Use when asked for my standup.",
    "disable-model-invocation: true",
    "allowed-tools: Bash(git log *)",
  ],
  `
Read yesterday's commits with \`git log --since=yesterday\`, mine only.

Write three short lists, in the language I write in:

- what I did,
- what I do next,
- what blocks me.
`,
)

/**
 * "Create with Claude": it says what it will do, asks one question, writes `SKILL.md` in the
 * session's folder (the draft whose editor it is docked beside), and ends.
 */
export const SKILLS_AUTHOR = conversation("skills-author", {
  plays: {
    origin: { plugin: "skills", kind: "author" },
    firstMessage: "I want to create the skill",
  },
  turns: [
    [
      step.say(
        "I'll write the skill **standup-notes**: a short SKILL.md you run with /standup-notes.",
      ),
      step.askQuestion(
        [
          {
            question: "Should Claude be able to run it by itself?",
            header: "Invocation",
            options: [
              { label: "No, only me", description: "It runs only when you type /standup-notes." },
              { label: "Yes", description: "Claude loads it when you talk about your standup." },
            ],
          },
        ],
        [
          step.think("A manual skill that reads git log: I limit Bash to git log."),
          step.writeFile("SKILL.md", STANDUP_NOTES),
          step.say(
            "It's written in `SKILL.md`: save it, then type /standup-notes in a new session to try it.",
          ),
        ],
      ),
    ],
  ],
})

/**
 * What the agent made from `review-changes` plays: Claude Code runs the skill (`Skill`), reviews,
 * and declares its verdict.
 */
export const REVIEW_CHANGES_AGENT = conversation("skills-review-changes-agent", {
  plays: { action: `agent:${REVIEW_CHANGES}` },
  turns: [
    [
      step.tool({
        tool: "Skill",
        input: { skill: REVIEW_CHANGES },
        result: `Launching skill: ${REVIEW_CHANGES}`,
      }),
      step.tool({
        tool: "Bash",
        input: { command: "git diff main...HEAD --stat" },
        result: " README.md | 2 +-\n 1 file changed, 1 insertion(+), 1 deletion(-)",
      }),
      step.say("One change, in the README. Nothing breaks; no test to add."),
      step.result({
        verdict: "ok",
        summary: "One change in the README; nothing breaks.",
        url: null,
      }),
    ],
  ],
})
