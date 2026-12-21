# The sandbox

`pnpm sandbox:team` (in this repository) runs `examples/team` against a fake GitLab and a scripted Claude Code, on a temporary home and ports of its own. Nothing leaves the machine and no real Claude Code or GitLab is involved.

The seed `ready` writes two workflows of mine, **Three reviewers** and **Review, then fix until green**, and the two agents they call, **Review for correctness** (which gives four findings on `team/api!42` rather than posting them) and **Fix the findings**. In a sandbox they are kept under the sandbox's home, never in a project.

From `examples/team`:

- `daive happen review-done` launches **Review for correctness** on `team/api!42` and returns once it has ended with its four findings: **Then** on its run offers **Fix the findings**, ready with them.
- `daive happen workflow-question` writes **Review, then ask me** as mine and launches it: once the review ends, its question waits for me in **Needs me**.
- `daive happen workflow-cut` launches **Three reviewers** with its three reviews held at work. Restart the sandbox on its home: the workflow picks up on its own and asks once about the three steps cut. `daive happen reviews-finish` lets reviews held at work end.
- GitLab's cues move the pipeline of a merge request: `pipeline-runs`, `pipeline-passes`, `pipeline-fails`, and `commits-pushed` for a new head commit. `daive happen clock` moves the clock on, for a wait.

Claude docked beside the bench plays a scripted conversation that writes **Review, then ask me** in two answers.
