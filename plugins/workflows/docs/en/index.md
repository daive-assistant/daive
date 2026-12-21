# Workflows

A workflow is a job I did once, step by step, on real data, that Daive keeps as a recipe: it can wait for a state, repeat a few times, ask me, and pick up again after a restart. Each launch is a **run** I follow in **Runs**, like an agent's.

A workflow is a tree of steps, never a free graph: what is drawn is what runs. Its steps are of eight kinds:

| Step | What it does |
|---|---|
| Action | Launches one of my actions (an agent, a script, another workflow) and waits for its end. |
| Function | Calls a plugin's function: a read, or a write that asks me every time. |
| Ask me | Asks me a question, and waits days if it must. |
| If | Runs the steps of the first case whose condition holds, else **Otherwise**. |
| In parallel | Runs its branches at once. |
| For each | Runs its steps for each item of a list, a few at once, 200 items at most. |
| Repeat | Runs its steps again until a condition holds, 5 turns at most. |
| Wait until | Waits a time, or until a condition on the target holds, up to a limit. |

What a step gave flows to the next ones by a **reference**: `{{ review.findings }}` alone is the value itself, typed; inside a text, it is text. Seen from outside, a **For each** is the list of what its items gave.

## Where workflows live

Each workflow is a JSON file of the project, `workflows/<name>.json`, kept in git with the code. The file is the source of truth: I can edit it by hand, and Daive reads it again at once. A file that does not read as a workflow, or that calls an action the project does not have, is listed with its problem and never launched. Positions on the canvas are computed, never stored: a diff shows only what the workflow does.

In a sandbox, workflows are kept under the sandbox's home instead: it never writes in a project.

Drafts, the last try of each draft and the copy a run keeps of its workflow stay in Daive's own folder of the project, never in git.

## Templates

**New** (`n` on the list) offers **Empty**, **From a run**, and two templates. A workflow made from a template is mine: I change it as I like.

| Template | What it does |
|---|---|
| Three reviewers | Three reviews of a merge request side by side: security, tests and clarity. |
| Review, then fix until green | A review, fixes until the pipeline of the fix passes (three turns at most), then the review's comments, after my yes. |

They call the agents `review-for-correctness` (a review that gives its findings rather than posting them) and `fix-findings`, and GitLab's function `post_review`: in a project that has other agents, the bench says which action is missing, and **Pick another** replaces it.

## Where to go next

- [The bench](bench.md): writing a workflow while it runs, `Then`, and the keyboard.
- [A run of a workflow](runs.md): the questions it asks, its budget, what happens when Daive restarts.
- [Limits](limits.md): what the decisions behind workflows leave out.
- [The sandbox](sandbox.md): trying it with `pnpm sandbox:team`.
