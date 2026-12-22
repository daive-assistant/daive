# My agents

The **Agents** page lists my agents. For each: its icon and color (the ones I [picked](editor.md#identity), else the robot), its title and what it does, the kinds of target it applies to (**Workspace** when it is launched on a workspace), its model, and its runs: how many, the share Claude declared OK, their median duration and their mean cost. Under the list, the latest runs of every agent.

Its header offers **Create with Claude**, **Start from a template** and **New agent**.

## Drafts {#drafts}

An agent I started, with a first change or a first message to Claude, and have not created yet is a draft (see [A draft first](editor.md#draft)). The **Drafts** list, above my agents, shows each with its title, where it comes from (a template, a copy), when it last changed, and **Claude is writing** while Claude is in a turn in it: **Resume** opens it again, the bin throws it away.

## Search and filter

- The search reads the title, the name, the description, the instructions and the names of the inputs.
- **All** shows every agent; a chip per kind of target keeps only the agents that apply to it.
- **Problems** keeps only the agents that have something to fix.

## A row

**Edit** opens the agent's editor; the Claude button beside it, **Change with Claude**, opens it with the conversation open. The chevron unfolds the row: what will run (inputs, folder, model, autonomy, operations), the instructions, the agent's file and its last ten runs, with:

- **Duplicate**: opens a copy of the agent in the editor, under a new name;
- **See runs** of the agent;
- **Delete**: a second click deletes its file; past runs stay.

A file of the `agents` folder that does not read as an agent shows as **Unreadable file**, with why: I fix it by hand, or delete it.

Without any agent, the page offers the [templates](index.md#templates), or to write an agent from scratch.
