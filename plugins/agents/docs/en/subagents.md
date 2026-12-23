# Agents as subagents

One of my agents can work inside a conversation, as a **subagent** of the session: Claude gives it a task, it works in the same folder, and its thread opens beside the conversation. A subagent is not a run. It has no run page, no place in the queue and no folder of its own. It is part of the session that started it.

## Which agents, in which session

A session is offered the agents bound to what it works on: the merge request of its run, or its workspace or worktree when I opened it by hand. An agent is offered when every input it requires has a source there, since nobody types inputs for a subagent; the [editor](editor.md#targets) says so under **Targets**. An agent kept to some workspaces is offered in their sessions only.

- A session opened by a script, by the author of an agent or with nobody behind it is offered none.
- Scripts and workflows are never subagents: they are runs, and Claude cannot launch an agent as a run either. It runs an agent only as a subagent.
- Buddy, the conversation of a space, is the exception: it is offered no subagent, and launches my agents as runs, each with my yes unless I let it start that one alone in that space.
- An agent bound to nothing the session works on is not offered there.
- A name Claude Code already uses (`plan`, `explore`) is written `agent-<name>`, and an agent of Claude Code with the same name as mine hides mine from that session: the list shows it as shadowed and nothing offers it.

## Three ways to start one

- **Claude proposes it.** A card shows the agent, the target, Claude's words, and **the task Claude gives it**, which I may change (**Back to Claude's** returns to its text). It says the folder it works in, the branch that folder is on, and warns when the agent expects another one. <kbd>⌘ ↵</kbd> runs it; **Not now** tells Claude my reason.
- **An event offers it.** A session that listens to events (see [When something happens](editor.md#subscriptions)) gets a letter about the event, and the card says which one it came after. If I let that offer run alone, the agent starts with no card, once for each target until I write to the session, and a line in the conversation says so.
- **I name it.** `@agent-` in the composer lists the agents of the session; <kbd>↵</kbd> inserts `@agent-rebase`. It starts with no card, once, because I named it. The same word in a merge request's title, in an agent's first message or in anything fetched from outside starts nothing: Daive makes it inert before Claude reads it.

## What a subagent can do, and what it cannot

- It works in **the session's folder**, with **the session's rights**: the same permission mode, the same tools and settings. Its definition never carries a mode or a tool list of its own, so it never has more than Claude does.
- **Daive's writes still ask me**, each call, with the card of the operation: posting a review, say. It says who asks. Its commands (`git push`) follow the session's mode, as Claude's do, and the card says which.
- It cannot start another subagent, and Claude cannot give it a model, an effort, a mode or a worktree of its own.
- It counts for the session: its cost is the session's, and its turns are bounded by the agent's own limit.
- Two writers share one folder: Claude may write while the subagent does. Claude is told not to edit the files the subagent works on while it runs; nothing enforces it.
- A subagent can ask for permissions as Claude does; the line of its task says **Needs me**.

**A subagent is not a sandbox.** It is code and commands run with my rights in my folder, as a session is. The card protects my attention and my money; it does not contain what the agent does once I let it run.

## Its line and its thread

Once started, the card becomes the line of the task: **Working**, **Needs me**, **Done**, **Failed** or **Stopped by me**, with **Stop** while it works and **Thread**, which opens its thread beside the conversation. The thread carries the agent's own title, such as “Rebase”, rather than the words Claude wrote for the call.

## When something is missing

- **Cut when Daive restarted.** Daive keeps the tasks of a session in memory. When it restarts while a subagent works, the process dies with it, and the line says so. **Run again** writes `@agent-<name> ` in the composer: nothing starts until I send it. What a pass gave is lost too: a card will ask again. What alone already used for a target stays used.
- **This agent is no longer in Daive.** The agent was deleted or renamed after Claude asked. The card keeps only **Not now**, and an event that offered it is cut.
- **Shadowed.** In the `@agent-` list, a line with ⊘ means Claude Code holds another agent under that name: it cannot be inserted.
- **A card left open.** It is set aside like any request after ten minutes, and my answer comes back to Claude when I give it.
- **Pause.** While automations are paused, letters that would start a subagent alone wait: Claude hears them when they resume.
