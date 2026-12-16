import { conversation, type Step, step } from "@daive/sdk/sandbox"

/** The plan of the demo, `done` steps completed and the next one under way. */
const plan = (done: number): Step =>
  step.todos(
    [
      "Find where the webhooks are sent",
      "Sign the body of the webhooks",
      "Run the webhook tests",
      "Sum up what is done",
    ].map((content, index) => ({
      content,
      status: index < done ? "completed" : index === done ? "in_progress" : "pending",
    })),
  )

const BEFORE = `export const send = async (url: string, body: unknown) =>
  fetch(url, { method: "POST", body: JSON.stringify(body) })`

const AFTER = `export const send = async (url: string, body: unknown, secret: string) => {
  const payload = JSON.stringify(body)
  const signature = createHmac("sha256", secret).update(payload).digest("hex")
  return fetch(url, { method: "POST", body: payload, headers: { "x-signature": signature } })
}`

const TESTS = "pnpm vitest run src/webhooks.test.ts"

/**
 * The demo of a whole session (the screenshots of the session page): a plan, a run of reads folded
 * into one group of five tools, a subagent and its report, an edit, a permission for the tests, then the
 * summary as a table and a line of code. The permission waits for the person: the page then shows
 * its card, the strip that points to it, the plan strip and the activity panel.
 */
export const demo = conversation("demo", {
  turns: [
    [
      plan(0),
      step.say("First I look at the project, then I start a subagent to search."),
      step.tool({
        tool: "Glob",
        input: { pattern: "src/**/*.ts" },
        result: "src/index.ts\nsrc/webhooks.ts\nsrc/webhooks.test.ts",
      }),
      step.tool({
        tool: "Read",
        input: { file_path: "src/index.ts" },
        result: '     1\texport { send } from "./webhooks.ts"',
      }),
      step.tool({
        tool: "Grep",
        input: { pattern: "fetch\\(", path: "src" },
        result: "src/webhooks.ts",
      }),
      step.tool({
        tool: "Read",
        input: { file_path: "src/webhooks.ts" },
        result: BEFORE.split("\n")
          .map((line, index) => `${String(index + 1).padStart(6)}\t${line}`)
          .join("\n"),
      }),
      step.tool({
        tool: "Bash",
        input: {
          command: "git log --oneline -3 -- src/webhooks.ts",
          description: "Recent history",
        },
        result: "a1b2c3d Send the webhooks\n9f8e7d6 Add the webhooks",
      }),
      step.subagent("Find where the webhooks go", [
        step.tool({
          tool: "Grep",
          input: { pattern: "send\\(", path: "src" },
          result: "src/index.ts",
        }),
        step.say("The webhooks go from `src/webhooks.ts`, unsigned: the body is sent as it is."),
      ]),
      plan(1),
      step.say("The subagent found where the webhooks are sent. I **sign the body** with an HMAC:"),
      step.tool({
        tool: "Edit",
        input: { file_path: "src/webhooks.ts", old_string: BEFORE, new_string: AFTER },
        result: "The file src/webhooks.ts has been updated successfully.",
      }),
      plan(2),
      step.askPermission({
        tool: "Bash",
        input: { command: TESTS, description: "Run the webhook tests" },
        allowed: [
          step.tool({
            tool: "Bash",
            input: { command: TESTS, description: "Run the webhook tests" },
            result:
              " ✓ src/webhooks.test.ts (4 tests) 9ms\n\n Test Files  1 passed (1)\n      Tests  4 passed (4)",
          }),
          plan(4),
          step.say(
            'Here is where I am:\n\n| Point | State |\n| --- | --- |\n| HMAC signature | fixed in `src/webhooks.ts` |\n| Internal URL | to filter |\n| Tests | the 4 pass |\n\n```ts\nconst signature = createHmac("sha256", secret).update(payload).digest("hex")\n```',
          ),
        ],
        denied: [
          step.say("All right, I do not run the tests: the signature is in place, to be checked."),
        ],
      }),
    ],
    [step.say("Noted: I filter the internal URL with the next message.")],
  ],
})
