# The sandbox

`pnpm sandbox:team` (in this repository) runs `examples/team`, the project that lists the agents, GitLab and Scripts plugins, against a fake GitLab and a scripted Claude Code, on a temporary home and ports of its own. Nothing leaves the machine and no real Claude Code or GitLab is involved.

The seed `ready` connects GitLab to its fake (posting is allowed, each post still asks me) and writes two agents of mine: **Fix the pipeline**, on a merge request, and **Review a merge request**, from its template. In a sandbox my agents are kept under the sandbox's home, never in a project: a sandbox writes nothing in the repository.

From `examples/team`, `daive happen pipeline-fails` fails the pipeline of a merge request: its page offers **Fix the pipeline** as the next step, and an automation on the event "Pipeline finishes" has something to launch. The scripted conversation of the agent reads the merge request and asks to post a review: the card shows the comment, and **Allow** posts it on the fake, where the Devtools list it.
