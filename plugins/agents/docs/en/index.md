# Agents

An agent is a set of instructions for Claude, ready to launch on a target: a merge request, a worktree, a workspace. I write it once; it then shows in the **Actions** menu of the targets it applies to, and each launch is a **run** I follow in **Runs**.

Each run opens a Claude Code session, in the folder the agent asks for, with its instructions. Claude works, then declares its **verdict**: OK, Blocked or Failed, with a summary and a link. The verdict is declared by Claude, not checked by Daive.

## Where agents live

Each agent is a JSON file of the project, `agents/<name>.json`, kept in git with the code: the team shares the agents it writes. The file is the source of truth: I can edit it by hand, and Daive reads it again at once. A file that does not read as an agent is listed with why, rather than hidden.

In a sandbox, they are kept under the sandbox's home instead: it never writes in a project.

Drafts (an agent I started and have not created yet) and runs stay in Daive's own folder of the project, never in git.

## Templates

Ten agents are ready to copy. The one I make from a template is mine: I change it as I like.

| Template | On | What it does |
|---|---|---|
| Review a merge request | a merge request | Reads it, writes a review, and posts it only once I approve each comment. |
| Fix the CI | a merge request | Finds why the pipeline failed, fixes it on the branch and pushes. Recommended at **Pipeline failed**. Hears when the merge request starts to conflict and offers the agent `rebase`. |
| Address threads | a merge request | Handles the unresolved threads I pick: changes the code, or drafts a reply for me. Recommended at **Threads to address**. |
| Implement from a description | a workspace | Implements what I describe in an isolated copy, with tests, and commits. |
| Rebase a branch | a merge request, a worktree | Rebases the branch onto its target, resolves conflicts and pushes. Recommended at **In conflict**. |
| Work on an issue | an issue | Reads the issue, then implements it in an isolated copy that starts from the branch of the issue that blocks it, with tests, and commits. It changes nothing on the issue. |
| Refine an issue | an issue | Reads the issue and the code, and tells me what it needs to be ready: criteria, open questions, a split. Recommended at **Refine**. It changes nothing on the issue. |
| Follow a channel | a followed channel | Reads what came since last time, keeps a short summary up to date and proposes replies when someone waits for me. It sends nothing. Runs on Sonnet. |
| Keep my knowledge | a workspace | Reads what my sessions and my tools ended with, and writes in my knowledge base what would have saved an hour. It changes no file. The Knowledge plugin can start it after my sessions. |
| Fill my knowledge | a workspace | Reads the docs, the code and my tools, writes the first things of my knowledge base (40 at most unless I say otherwise), and says what it left. It changes no file. |

A template shows only when the project has every kind of target it applies to: the merge request ones need the GitLab plugin, the pull request ones the GitHub plugin, the issue ones the Linear plugin, the channel one the Slack plugin. The two that write my knowledge base show when the project has the tools of the Knowledge plugin. An agent made from **Fix the CI** listens for conflicts and offers an agent named `rebase`: if I have none (make it from **Rebase a branch**), that one event is not listened to, its row says so, and the agent starts as it would without it.

## Subagents

An agent bound to what a session works on is also offered to that session's Claude as a **subagent**, and I can name it with `@agent-` in the composer. See [Agents as subagents](subagents.md).

## Nothing is written outside without me

An agent reaches another service only through the operations of a plugin, such as reading a merge request or posting a review. Every operation that writes asks me at each call, with exactly what will leave: no autonomy, no permission mode and no automation skips it. What Claude Code runs itself in the session (a `git push` through its terminal) follows the session's permission mode: see [Autonomy](editor.md#autonomy).

## Where to go next

- [My agents](agents.md): the list, the filters, what a row shows.
- [Writing an agent](editor.md): the editor, section by section.
- [A run of an agent](runs.md): what happens at launch, when the agent is blocked, when Daive restarts.
- [Launching an agent from an automation](automations.md): asking me first, or alone, and what a session launched alone may do.
- [The sandbox](sandbox.md): trying it with `pnpm sandbox:team`.
