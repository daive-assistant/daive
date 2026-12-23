# Workflows

A workflow is a job I did once, step by step, on real data, that Daive keeps as a recipe: it can wait for a state, repeat a few times, ask me, and pick up again after a restart. Each launch is a **run** I follow in **Runs**, like an agent's.

A workflow is a tree of steps, never a free graph: what is drawn is what runs. Its steps are of ten kinds:

| Step | What it does |
|---|---|
| Action | Launches one of my actions (an agent, a script, a form, a page or a Markdown text of Templates, another workflow) and waits for its end. It can also [go on in the session](sessions.md) of an agent before it. |
| Function | Calls a plugin's function: a read, or a write, which asks me unless I [allowed it](runs.md#writes). |
| Code | Runs a few lines I write in the step, for it alone: [code in a step](code.md). |
| Record an event | Records one of my events (Tooling › Events) with the values I give it, once even when the run starts again after a restart. It asks nothing; my automations may start on it. |
| Ask me | Asks me a question, and waits days if it must. |
| If | Runs the steps of the first case whose condition holds, else **Otherwise**. |
| In parallel | Runs its branches at once. |
| For each | Runs its steps for each item of a list, a few at once, 200 items at most. |
| Repeat | Runs its steps again until a condition holds, 5 turns at most. |
| Wait until | Waits a time, or until a condition on the target holds, up to a limit. |

What a step gave flows to the next ones by a **reference**: `{{ review.findings }}` alone is the value itself, typed; inside a text, it is text. Seen from outside, a **For each** is the list of what its items gave.

`{{ vars.backendDevs }}` is a constant of the project (**Tooling › Variables**), offered with the values of the steps. A run keeps the values it started with, a restart included; an agent or a script it launches reads them at its own start. When a variable it uses has a value I did not approve on this machine, [the writes I allowed](runs.md#writes) ask me again. A step named `vars` keeps its name and its meaning: the workflow then reads no variable until I rename the step.

## Where workflows live

Each workflow is a JSON file of the project, `workflows/<name>.json`, kept in git with the code. The file is the source of truth: I can edit it by hand, and Daive reads it again at once. A step that holds a key its kind does not have is a problem, shown at its place. A file that does not read as a workflow, or that calls an action the project does not have, is listed with its problem and never launched. Positions on the canvas are computed, never stored: a diff shows only what the workflow does.

In a sandbox, workflows are kept under the sandbox's home instead: it never writes in a project.

Drafts, the last try of each draft and the copy a run keeps of its workflow stay in Daive's own folder of the project, never in git.

## The list

**Workflows** shows each workflow as a card: its state (**Ready**, or its problems), its description, what it starts from and how many steps it has. The field above searches them, and the chips keep those that start from one kind of target, or from none (**By itself**). A card leads to its editor; its foot has **Launch**, **Edit**, **Delete** and a `…` menu (duplicate, download its file, its runs). A file that does not read as a workflow has its card too, with what is wrong and where.

**Launch** on a workflow that starts from a target asks **On what**: one of my recent targets, or a reference or an address I type.

A draft I did not keep yet waits above the list, with **Resume**.

**New workflow** (`n`) opens an empty editor, **Write with Claude** the same with Claude beside it, and the `…` menu starts from a run I did.

## Templates

Under my workflows, **Start from a template** offers two of them. A workflow made from a template is mine: I change it as I like.

| Template | What it does |
|---|---|
| Three reviewers | Three reviews of a merge request side by side: security, tests and clarity. |
| Review, then fix until green | A review, fixes until the pipeline of the fix passes (three turns at most), then the review's comments, after my yes. |

They call the agents `review-for-correctness` (a review that gives its findings rather than posting them) and `fix-findings`, and GitLab's function `post_review`: in a project that has other agents, the editor says which action is missing, and **Pick another** replaces it.

## Where to go next

- [The editor](bench.md): the canvas, trying each step for real, `Then`, Claude, and the keyboard.
- [Code in a step](code.md): parse a text, build a message, follow a pipeline, without a script of its own.
- [Going on in a session](sessions.md): send a message to an agent of an earlier step, which gives its outputs again.
- [A run of a workflow](runs.md): the questions it asks, its budget, what happens when Daive restarts.
- [Limits](limits.md): what the decisions behind workflows leave out.
- [The sandbox](sandbox.md): trying it with `pnpm sandbox:team`.
