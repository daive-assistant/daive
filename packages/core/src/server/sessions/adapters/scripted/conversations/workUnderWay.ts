import { conversation, step } from "@daive/sdk/sandbox"

/** The cue that ends the tests the turn waits on. */
export const WORK_TESTS_END = "work-tests-end"
/** The cue that ends the watch of the checks: Claude answers by itself. */
export const WORK_CHECKS_END = "work-checks-end"
/** The cue that makes the agent that tries again fail. */
export const WORK_AGENT_FAILS = "work-agent-fails"
/** The cue that ends the agent that finds the senders: Claude resumes by itself. */
export const WORK_SENDERS_END = "work-senders-end"
/** The cue on which the agent that checks the receivers asks a permission. */
export const WORK_RECEIVERS_ASK = "work-receivers-ask"
/** The cue that fills the queue: Claude starts 200 short tasks. */
export const WORK_MANY = "work-many"
/** How many short tasks `work-many` starts. */
export const WORK_MANY_TASKS = 200

/** The jobs of the queue, one short command each, in the background. */
const jobs = Array.from({ length: WORK_MANY_TASKS }, (_, index) =>
  step.task({
    kind: "shell",
    label: `node jobs/run.js ${index + 1}`,
    steps: [step.wait(200 + (index % 20) * 50)],
    end: { state: "done", summary: "Done" },
  }),
)

/**
 * Work under way, as a real session does it: an agent that finds the senders (`work-senders-end`,
 * then Claude resumes by itself), one that checks the receivers and asks a permission
 * (`work-receivers-ask`), the tests in watch mode in the background until I stop them, an agent
 * that reviews in the background with a command of its own, an agent that tries again then fails
 * (`work-agent-fails`), a monitor of the checks (`work-checks-end`), a monitor of the queue whose
 * fill starts 200 short tasks (`work-many`), a preview server that ends without a word, a
 * compaction, and the tests in the foreground (`work-tests-end`), which I can send to the
 * background (`b`). Once the review and the checks ended, Claude answers each by itself, in the
 * order they ended.
 */
export const workUnderWay = conversation("work-under-way", {
  turns: [
    [
      step.say(
        "I look for the senders and the receivers at once, keep the tests watching, review the error handling and look for flaky tests in the background, watch the checks, then run the tests.",
      ),
      step.task({
        kind: "agent",
        label: "Find the senders",
        detail: "Explore",
        steps: [
          step.tool({
            tool: "Grep",
            input: { pattern: "fetch\\(", path: "src" },
            result: "src/webhooks.ts",
          }),
          step.progress({ tokens: 9_000, tools: 1, lastTool: "Grep" }),
          step.waitCue({ name: WORK_SENDERS_END }),
          step.say("One sender: src/webhooks.ts posts each event."),
        ],
        end: { state: "done", summary: "One sender, in src/webhooks.ts." },
        // biome-ignore lint/suspicious/noThenProperty: the scripted step names what follows it `then`
        then: [step.say("The senders are found: one, in src/webhooks.ts. I sign its body.")],
      }),
      step.task({
        kind: "agent",
        label: "Check the receivers",
        detail: "Explore",
        steps: [
          step.tool({
            tool: "Read",
            input: { file_path: "src/receivers.ts" },
            result: "export const receive = (request) => verify(request.headers)",
          }),
          step.progress({ tokens: 7_000, tools: 1, lastTool: "Read" }),
          step.waitCue({ name: WORK_RECEIVERS_ASK }),
          step.askPermission({
            tool: "Bash",
            input: { command: "pnpm vitest run receivers" },
            allowed: [
              step.tool({
                tool: "Bash",
                input: { command: "pnpm vitest run receivers" },
                result: " Test Files  2 passed (2)\n      Tests  9 passed (9)\n",
              }),
              step.say("The receivers check the signature: 9 tests pass."),
            ],
            denied: [step.say("I read the receivers' tests instead of running them.")],
          }),
        ],
        end: { state: "done", summary: "The receivers check the signature." },
      }),
      step.task({
        kind: "shell",
        label: "pnpm test --watch",
        detail: "pnpm test --watch",
        steps: [
          step.output(" DEV  v5.1.2\n"),
          step.output(" Test Files  38 passed (38)\n      Tests  214 passed (214)\n"),
          // It watches until I stop it.
          step.wait(3_600_000),
        ],
        end: { state: "done", summary: "Stopped watching." },
      }),
      step.task({
        kind: "monitor",
        label: "Watch the queue",
        detail: "tail -f queue.log",
        steps: [step.output("0 jobs\n"), step.waitCue({ name: WORK_MANY })],
        end: { state: "done", summary: "200 jobs arrived." },
        // biome-ignore lint/suspicious/noThenProperty: the scripted step names what follows it `then`
        then: [step.say("200 jobs arrived: I run each of them in the background."), ...jobs],
      }),
      step.task({
        kind: "agent",
        label: "Review the error handling",
        detail: "general-purpose",
        steps: [
          step.say("I look for errors that are swallowed in src/."),
          step.task({
            kind: "shell",
            label: 'rg "catch \\(" src',
            background: false,
            steps: [
              step.wait(6_000),
              step.output(
                "src/queue.ts:42:  } catch (error) {}\nsrc/queue.ts:88:  } catch {}\nsrc/webhooks.ts:17:  } catch (_) {}\n",
              ),
            ],
            end: { state: "done", summary: "3 matches" },
          }),
          step.progress({ tokens: 18_000, tools: 1, lastTool: "Bash" }),
          step.tool({
            tool: "Read",
            input: { file_path: "src/queue.ts" },
            result:
              "export const drain = async () => {\n  try {\n    await flush()\n  } catch (error) {}\n}",
          }),
          step.progress({ tokens: 48_000, tools: 2, lastTool: "Read" }),
          step.say(
            "Three errors are swallowed: src/queue.ts at lines 42 and 88, src/webhooks.ts at line 17.",
          ),
        ],
        end: {
          state: "done",
          summary: "Three errors are swallowed in src/queue.ts and src/webhooks.ts.",
        },
        // biome-ignore lint/suspicious/noThenProperty: the scripted step names what follows it `then`
        then: [step.say("The review found three swallowed errors. I fix them once the tests ran.")],
      }),
      step.task({
        kind: "agent",
        label: "Find flaky tests",
        detail: "general-purpose",
        steps: [
          step.tool({
            tool: "Grep",
            input: { pattern: "retry", path: "test" },
            result: "test/queue.test.ts\ntest/webhooks.test.ts",
          }),
          step.retryAgent({ attempt: 1, of: 10, status: 529 }),
          step.retryAgent({ attempt: 2, of: 10, status: 529 }),
          step.retryAgent({ attempt: 3, of: 10, status: 529 }),
          step.waitCue({ name: WORK_AGENT_FAILS }),
        ],
        end: { state: "failed", summary: "API Error: 529 overloaded" },
      }),
      step.task({
        kind: "monitor",
        label: "Watch the checks",
        detail: "gh pr checks --watch",
        steps: [
          step.output("build\tpending\nlint\tpending\ntest\tpending\n"),
          step.waitCue({ name: WORK_CHECKS_END }),
          step.output("build\tpass\nlint\tpass\ntest\tpass\n"),
        ],
        end: { state: "done", summary: "The checks passed." },
        // biome-ignore lint/suspicious/noThenProperty: the scripted step names what follows it `then`
        then: [step.say("The checks passed. I merge the last fixup.")],
      }),
      step.task({
        kind: "shell",
        label: "vite preview",
        detail: "vite preview --port 4173",
        steps: [step.output("  ➜  Local:   http://localhost:4173/\n"), step.wait(15_000)],
        end: { state: "silent" },
      }),
      step.compact({ before: 162_000, after: 24_000 }),
      step.task({
        kind: "shell",
        label: "pnpm test",
        background: false,
        steps: [
          step.output(" RUN  v5.1.2\n"),
          step.waitCue({ name: WORK_TESTS_END }),
          step.output(" Test Files  38 passed (38)\n      Tests  214 passed (214)\n"),
        ],
        end: { state: "done", summary: "214 tests passed." },
      }),
      step.say("The tests pass: 214 of 214."),
    ],
  ],
})
