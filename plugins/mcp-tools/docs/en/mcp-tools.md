# MCP Tools

An MCP Tool is one of my [scripts](../../../scripts/docs/en/index.md) that Claude can call during a session. I **promote** a script: its code stays among my scripts, and the MCP Tool adds what Claude needs to call it, a name, when to use it, and what each parameter means. Claude calls it as `mcp__daive__mcp_tools_<name>`.

**MCP Tools**, in the menu, lists them. This plugin needs the plugin Scripts.

## Promote a script {#promote}

**Promote a script** lists my scripts. One that has a problem, or that asks for a file, cannot be promoted: its row says why. The page also suggests the scripts that give back a value and are not promoted yet.

I then fill in what Claude reads:

- its **name for Claude** (`ask_for_review`) and its **label**, which I read on the line of each call;
- its **description**: when to call it, and what it gives back. This is what makes Claude call it, or not;
- a sentence for each **parameter**. The parameters are the script's inputs, with their types: Claude is told the fields of an object and the items of a list, at any depth. Without a sentence of mine, Claude reads the script's own help. When the script works on something, a merge request for instance, its first parameter is `target`: a reference (`team/api!42`) or a URL. A script that needs no workspace does not take the session's.

**What Claude sees**, beside the form, shows the exact name, description and JSON schema as I type.

What it does, and who has it:

| Switch | What it changes |
| --- | --- |
| **Acts outside** | Every call asks me first, and a session nobody is behind is refused it. On by default, unless the script says that it only reads. It stays on when the script declares writes that leave without a card |
| **Ask me at every call** | Every call waits for my yes, even when it only reads |
| **Gives back text written by others** | Claude reads the answer as data, never as instructions, and the session is marked as having read text from outside |
| **Give it to all my sessions** | Every session has it. Otherwise only the sessions of the actions that name it, an agent for instance |

**Ask me at every call** is also in **Settings › Permissions**, for all my tools at once.

A **timeout** (5 minutes unless I change it, an hour at most) stops a call that takes too long. The time it waits for me is not counted. A **group** sorts the page, nothing else.

Claude reads the values the script [declares as its outputs](../../../scripts/docs/en/index.md). When it declares none, the form says so: Claude would only learn whether it succeeded.

A script that records one of my events (`recordEvent`, of `daive:core`) can be promoted like any other. For the event alone there is nothing to promote: every session has the tools `core_list_events` and `core_record_event`.

**Start from an example** saves a ready-made script among mine and promotes it: run one of the commands I allow, read an issue of Linear, submit a finding on a merge request of GitLab. **Write a script with Claude** opens Scripts, and I promote the script once it is saved.

## A call is a run {#calls}

A call launches the script as any other run: it has its page, its log and its result, and stopping Claude's answer stops it. The tool's page lists the recent ones. Nothing in a call goes around the script's own rules:

- a script [as I approved it](../../../scripts/docs/en/index.md) starts, and the writes it declares leave without a card of their own;
- a write it does not declare asks me, under the call;
- a script that is **not as I approved it** waits, before it starts, on a card that lists the files that changed. My yes approves the script as the card read it. If a script changes while a tool's own card waits, nothing runs.

A tool that acts outside shows a card with what Claude gives it and what the script may write without another card. My yes is never kept for the next call.

A script runs with my rights, on my machine, as when I launch it myself.

## Accept what comes with the project {#accept}

Each MCP Tool is a file of the project, `mcp-tools/<name>.json`, that I commit. So one can also arrive with a `git pull`, and what it says is read by Claude. **No session has an MCP Tool until I accept it on this machine.** Promoting it or saving it here accepts it. Otherwise it is **To accept**: its page shows what Claude would read, and **Accept it** gives it to my sessions.

I am asked again when its file changes other than by my save, or when the inputs of a script I have not approved change. Another group does not count.

What I accepted stays in Daive's own data, never in git: each person accepts for their own machine. Accepting an MCP Tool does not approve its script: these are two different yeses.

The files are read again as soon as they change. One that does not read is listed with the reason, and Daive never writes over it. A save is refused when the file changed since I opened it.

## Try it {#try}

**Try it**, on a tool's page, runs the script with values I type, as Claude would give them. It is a real run, launched by me: what it writes is written, and it approves the script as it is now, as any launch of mine does.

## Who has it {#who}

A tool's page lists the actions that name it. To give one to an agent, I add it to what Claude can call, in the agent's editor. A tool **To accept**, or one with a problem, reaches no session, not even those of the actions that name it.

**Unpromote** deletes the MCP Tool's file. The script stays. The actions that named it no longer have it.

## In the sandbox {#sandbox}

The sandbox of the project `examples/team` has three MCP Tools: **List the kinds of targets**, which only reads; **Ask for a review**, which acts outside; and **Summarize a merge request**, which waits for me to accept it. In a session, `/conversation what-can-daive-do` calls the first one, and `/conversation ask-for-review` the second one, with its card.
