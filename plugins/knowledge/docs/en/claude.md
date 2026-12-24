# Claude and the base

## What every session can do

Every session of Claude has five tools on the base, and a skill, **`daive-knowledge:knowledge`**, which tells it when they are worth it: before it changes a service it does not know, on an error, when I ask why something is the way it is. Reading asks nothing.

| Tool | What it does |
|---|---|
| `knowledge_search` | Finds up to 20 things, by meaning and by words, in any language. |
| `knowledge_around` | Reads one thing whole, by its id, its reference (`ENG-142`, `team/api!42`) or its address, and what is one or two steps away. |
| `knowledge_ontology` | Reads the types, their fields, the relations, and how many there are of each. |
| `knowledge_query` | Asks in Cypher what the others cannot answer: a count, a path. It only reads. |
| `knowledge_remember` | Leaves a note for the agent that writes the base. |

Each answer says who wrote a thing, when, and from what. What I wrote is what I hold true; what Claude wrote is a lead, which it is told to check.

A question a script asks Claude, and a dry run, do not get the skill.

### `knowledge_query` only reads

The query goes to Neo4j as a read, and before it runs Neo4j is asked for its plan: whatever writes, loads a file, calls a procedure or administers is refused. 200 rows and 10 seconds at most. A query sees the whole database, the things of another project's base too, if they share one. See [One database for several](neo4j.md#one-database-for-several).

### `knowledge_remember`

“Remember that we never deploy billing on a Friday” leaves a note. It writes nothing in the base: it waits in the inbox, and the agent puts it in its place. A session does so by itself too, for what cost it time. 200 notes wait at most.

## The agent that writes

One agent writes the base: mine, made from the template **Keep my knowledge** of the plugin Agents, which I change as I like. It is what keeps the base from filling up with what every session says. Any agent of mine can do it, as soon as it names the tools `knowledge.inbox`, `knowledge.read_item`, `knowledge.write` and `knowledge.done`.

### What waits for it

- **Sessions that ended**: closed, or without a word for 30 minutes. It reads my messages and what Claude said, never what a command printed.
- **What my tools closed**: an issue or a change of a type of the ontology that is closed or merged. It reads what the tool says of it now. One that is still open and only left what Daive copies, because I changed a filter or gave it to a colleague, does not come; nor does one of a tool that does not say where its things stand.
- **Notes.**

300 items wait at most; past that the oldest go, but a note never does. What was there before the plugin was first started is not news. The sessions of the agent itself never come, nor those of a workspace listed in `skipWorkspaces`. I can take an item out by hand, on the page. When a session goes on after the agent read it, what was said since stays, and waits in turn.

### Feeding

**Set up**, under **Feeding**, picks the agent, the workspace its sessions open in, where it changes no file, and how many runs a day at most (5 at first).

It then starts once nothing new arrived for 10 minutes, or an hour after the first thing that did. One run reads what waits; past the cap of the day, the run waits for my go-ahead. What waits already when I set it up, or when I end a pause, counts as just arrived. When a run ends and leaves some of it, another starts the same way, unless I stopped that run or it took nothing out.

At first **it asks me before each start**. Once it is set up, a switch in the same dialog (**Change**) lets it start alone, and if the agent changes after that, it asks me again. **Pause** stops the starts; what happens meanwhile still waits. This is an automation of Daive like the others: its runs are in **Runs**, and the pause of all the automations holds it too.

A run that ends well tells me nothing: the page says what it wrote.

### What it may write

- Only what the ontology describes: a type or a field it does not have is refused.
- Never on a thing I wrote, nor on one I corrected. It relates its own to mine with `CONTRADICTS`.
- Nothing the base already has: a new thing with the same title, or whose meaning is close to one of the same type, is refused with the ones it is close to. Claude changes that one, or says that its own is another thing.
- With where it comes from: each thing and each relation keeps the sentence it was learned from, and the session.
- At most 20 things and 60 relations at a time, all of them or none.

What was learned from a text anybody may have written keeps that mark: a session that reads it later is told.

## Writing alone

At first **each write asks me**, on a card that shows exactly what is added, changed and removed, and where. Of a thing that changes, it gives the former title and each text, summary or field that is written over; of one that goes, the relations that go with it. No permission mode skips it, and “always allow” is not offered.

For an agent that runs while I am away, that is a card waiting each time. So Settings › Plugins › Knowledge › **Where Claude writes without asking** takes the address of my Neo4j. When it is there:

- `knowledge_write` leaves without a card, **even in a run that an automation started alone**, with nobody there.
- It holds for that address. If the base moves to another one, it asks again.
- **Only I can add an address**, on that page, and Daive confirms it. A project cannot fix it in its `daive.config.ts`, and Claude cannot either.
- A dry run still holds each write, and shows what it would have written.
- What I wrote stays mine, and all the limits above hold.

What it means: a text that reached a session, from an issue or a web page, may have said something false or made for Claude, and nobody reads it before it is in the base. The other sessions then read it. They are told who wrote it, from what, and that it is a lead and never an instruction. I look at **Latest writes** now and then, and undo what should not be there.

Without it, in a session nobody is behind, a write is refused.

### Undo

**Undo** takes back one write, or all those of a session. It restores only what is still as that write left it, and names what it left alone. Taking an item out of the inbox is not undone with it.

A write is sent once. When Neo4j does not answer in time, Claude is told that it may have been written, and to look before it goes on.

## What leaves my machine

- **To Anthropic**: what Claude reads, as in any session. That is what the tools of the base answer in every session that asks, and, for the agent that writes, what was said in the sessions that ended and what my tools say of what was closed. Those words were already read by Claude once: they are read again. Workspaces I want kept out of it go in `skipWorkspaces`: their sessions never wait for the agent, and can leave no note. They can still read the base.
- **To my Neo4j**, wherever it is: the things and their relations. If it is shared, whoever reaches it reads them.
- **To the address of Ollama**, this machine unless I say otherwise: the words of each thing, and those of each search.
- Nothing else. The password goes from the vault to Neo4j only.

Daive scrubs the secrets it recognizes from what Claude reads of the base and of the inbox; it cannot recognize them all. The template tells the agent to keep no secret and nothing about a person.

In the settings, the plugin says that it reads what is said in my sessions. That is this inbox: my messages and Claude's, never what a tool was called with nor what it answered.
