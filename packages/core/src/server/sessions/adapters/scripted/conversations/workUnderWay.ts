import { conversation, step } from "@daive/sdk/sandbox"

/** The cue that ends the tests the turn waits on. */
export const WORK_TESTS_END = "work-tests-end"
/** The cue that ends the watch of the checks: Claude answers by itself. */
export const WORK_CHECKS_END = "work-checks-end"
/** The cue that makes the agent that tries again fail. */
export const WORK_AGENT_FAILS = "work-agent-fails"

/**
 * Work under way, as a real session does it: an agent that reviews in the background with a command
 * of its own, an agent that tries again then fails (`work-agent-fails`), a monitor of the checks
 * (`work-checks-end`), a preview server that ends without a word, a compaction, and the tests in the
 * foreground (`work-tests-end`). Once the review and the checks ended, Claude answers each by itself,
 * in the order they ended.
 */
export const workUnderWay = conversation("work-under-way", {
  turns: [
    [
      step.say(
        "I review the error handling and look for flaky tests in the background, watch the checks, then run the tests.",
      ),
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
          step.progress({ tokens: 18_000, tools: 3, lastTool: "Bash" }),
          step.tool({
            tool: "Read",
            input: { file_path: "src/queue.ts" },
            result:
              "export const drain = async () => {\n  try {\n    await flush()\n  } catch (error) {}\n}",
          }),
          step.progress({ tokens: 48_000, tools: 12, lastTool: "Read" }),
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
