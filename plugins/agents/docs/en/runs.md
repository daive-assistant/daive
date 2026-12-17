# A run of an agent

1. I launch the agent from a target, or from a workspace. The launch dialog shows **What will run** and the inputs to fill.
2. Daive prepares the folder (the workspace, an isolated copy or the target's branch), then opens **one** Claude Code session, named after the agent and the target (`fix-ci · team/api!42`), with the agent's model, effort, autonomy and turn limit.
3. Daive sends the instructions, the inputs replaced. Text written by others is fenced in them, given as data.
4. When Claude has finished its answer, it declares its verdict. The run shows it as declared: **OK**, **Blocked** or **Failed**, with its summary and link. A link to a known target (a merge request) becomes a “produced by” link of this run.
5. If the agent declares an [output](editor.md#output), Claude gives it with its verdict. It shows in the run's **Output** card, under the verdict, as fields or a text; **Copy** gives it as Markdown. The conversation shows it too.

An automation can launch an agent too, when an event happens (a pipeline fails): the run is the same, and its page says which rule launched it. Launched alone, its session opens in my default permission mode at most: see [automations](automations.md).

## When it writes outside

When Claude calls an operation that writes, such as posting a review, the run waits for me: a card shows exactly what will leave (each comment of a review, at its file and line). **Allow** sends it; **Deny** sends nothing, and Claude is told so. Nothing allows a write in advance.

## When the agent is blocked

A **Blocked** verdict puts the run in wait for my answer: its page and the list of runs say so, and a notification tells me. I write to it in its session; the run goes on and follows its next answer.

## The turn limit

An answer that reaches the turn limit stops: the run fails with the limit badge. I can **Resume** it: Daive asks Claude to continue where it stopped.

## When Daive restarts

A run that was waiting for my answer is followed again at restart, without redoing what was done. A run interrupted while it worked can be **Resumed** the same way.
