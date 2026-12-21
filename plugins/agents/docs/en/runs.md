# A run of an agent

1. I launch the agent from a target, or from a workspace. The launch dialog shows **What will run** and the inputs to fill.
2. Daive prepares the folder (the workspace, an isolated copy or the target's branch), then opens **one** Claude Code session, named after the agent and the target (`fix-ci · team/api!42`), with the agent's model, effort, autonomy and turn limit.
3. Daive sends the instructions, the inputs replaced. Text written by others is fenced in them, given as data.
4. When Claude has finished its answer, it declares its verdict. The run shows it as declared: **OK**, **Blocked** or **Failed**, with its summary and link. A link to a known target (a merge request) becomes a “produced by” link of this run.
5. If the agent declares an [output](editor.md#output), Claude gives it with its verdict. It shows in the run's **Output** card, under the verdict, as fields or a text; **Copy** gives it as Markdown. The conversation shows it too.

An automation can launch an agent too, when an event happens (a pipeline fails): the run is the same, and its page says which rule launched it. Launched alone, its session opens in my default permission mode at most: see [automations](automations.md).

## Checks

An agent may declare **checks**: commands Daive runs in the run's folder once Claude has declared that it is done, such as `node --test` or `pnpm test --filter billing`. I write them in the editor's [Checks](editor.md#checks) section, which keeps them in the agent's file:

```json
"checks": {
  "commands": [
    { "name": "test", "run": "node --test" },
    { "name": "types", "run": "pnpm typecheck", "timeout": 300 }
  ]
}
```

A name is lower case letters, digits and dashes; five checks at most; each stops after its `timeout` in seconds (ten minutes when absent, thirty at most).

- The commands run one after the other, in my own shell, with my rights, on the code Claude just wrote. **It is not a sandbox**: a check can do anything I can do. Write only commands I would run myself in that folder.
- The commands decide, not Claude's verdict. A command that does not exit with `0` fails the run (`Checks failed: test.`), even when Claude declared **OK**.
- The run's page shows **Checked by Daive** beside **Declared by Claude**, in the place of **Seen by Daive**, whose facts (the commands its sessions ran, the files changed) become its last line: each command, how it ended and how long it took, and what it printed, as plain text. What a command prints shows as it runs. A value of my vault is hidden everywhere it would show. In the list of runs, its line says **Checked**, **Repaired**, **Flaky**, **Unsettled** or **Check failed**; nothing when the checks were skipped. The launch dialog says **Then checks: test, types**, the commands in its tooltip.
- An agent without checks says **Declared by Claude, not checked** under its verdict, with **Add a check**, which opens its editor.
- When Claude declared **Failed**, the commands do not run: there is nothing to check.
- **One repair.** When a command fails, Claude gets the work back **once**: Daive sends it what the failed commands printed (30 000 characters in all), and tells it not to weaken a test. Whatever its answer, the commands run again and decide: **Passed after one repair**, or **Checks failed · after one repair**. Never a second repair, not after a restart, not with **Check again**. A command not found is not Claude's fault: no repair is spent on it. To fail at once instead, add `"repair": false` to `checks`.
- **Without me.** What I approve is the command in that workspace, not the code it runs. My own launch approves its commands there, and so does my yes to an automation that starts alone on that very agent file. A run an automation or a plugin launched alone runs only commands I approved in that workspace; for any other, a card asks me first (**Run these checks?**), and my yes approves them. **Skip the checks** ends the run as Claude declared it, **Not checked**.
- **After text written by others** (a run that read an issue, a merge request, a page), a card asks me before the checks run, even on my own launch: the checks run the code Claude wrote after reading it. Not when a session of the run worked in `auto`, since Claude could already run anything there. That yes holds for this run alone.
- **Check again**: I fix the last detail myself, then click **Check again** on the failed run. The commands run again on the folder as it is now; Claude is not called. If they pass, the run succeeds.
- **Stop** stops the command under way. A run whose checks a restart of Daive cut can be **Resumed**: the commands run again, never the agent.

## When it writes outside

When Claude calls an operation that writes, such as posting a review, the run waits for me: a card shows exactly what will leave (each comment of a review, at its file and line). **Allow** sends it; **Deny** sends nothing, and Claude is told so. Nothing allows a write in advance.

## When the agent is blocked

A **Blocked** verdict puts the run in wait for my answer: its page and the list of runs say so, and a notification tells me. I write to it in its session; the run goes on and follows its next answer.

## The turn limit

An answer that reaches the turn limit stops: the run fails with the limit badge. I can **Resume** it: Daive asks Claude to continue where it stopped.

## When Daive restarts

A run that was waiting for my answer is followed again at restart, without redoing what was done. A run interrupted while it worked can be **Resumed** the same way.
