# Knowledge

What a project learned is lost when a session closes: why a service times out, what was decided and what was left out, which change broke what. This plugin keeps it as a graph of **things** and **relations**, in a Neo4j of my own.

- I describe the types of things that matter: the [ontology](ontology.md), a file of the project.
- I write things myself, or an agent of mine reads what my sessions and my tools ended with and keeps what is worth keeping.
- Every session can [ask the base](claude.md): before it changes a service, or when it meets an error.

This is an early version: what it offers grows from one step to the next.

## Connect

The page **Knowledge** (`#/p/knowledge`) goes on by itself, step by step, once the base answers.

### 1. Have a Neo4j

One I already have, or a new one on this machine with Docker:

```sh
docker run -d --name daive-neo4j --restart unless-stopped \
  -p 127.0.0.1:7474:7474 -p 127.0.0.1:7687:7687 \
  -v daive-neo4j:/data \
  -e NEO4J_AUTH=neo4j/a-password-of-mine \
  neo4j:community
```

- It listens on `127.0.0.1` only: without that prefix, Docker opens the ports to my whole network.
- What it holds is in the volume `daive-neo4j`, which outlives the container.
- The password is of my choosing, 8 characters or more. Neo4j takes it the first time only: later, I change it in Neo4j.
- Daive uses port 7474 alone. Port 7687 is for [Neo4j Browser](neo4j.md#look-at-it-in-neo4j-browser).

Daive installs, starts and stops nothing here. When the container is stopped, the page says that Neo4j does not answer and tries again by itself, every 30 seconds.

### 2. Give its address and its password

In Settings › Plugins › Knowledge. The address is the **HTTP** one, `http://localhost:7474`, not `bolt://` nor `neo4j://`. Outside of this machine it must be `https`: the vault sends the password over nothing else.

The password goes in the vault, on its own page: it alone reads it and sends it, to that address only, once I accepted it there. **Test connection** then tells the version of Neo4j, whether it keeps each thing once, whether it compares by meaning (Neo4j 5.18 or later), and whether the model answers.

### 3. Search by meaning, with Ollama

“Payments time out after a deploy” should find “the pool is not drained on shutdown”. For that, a model on this machine turns each thing into numbers. With [Ollama](https://ollama.com) installed:

```sh
ollama pull embeddinggemma
```

That is all: Daive looks for it at `http://localhost:11434`. Without it everything works, but the search goes by words, and the page says so. It is computed in the background, so a thing I just wrote is found by its words first, and by its meaning within a minute or so.

### 4. Describe what matters

**Create with Claude** opens a conversation beside the editor: I say what we keep explaining and what cost us a day, Claude looks at the kinds my tools have and proposes a few types and relations. **Write it myself** opens the same editor, empty. Nothing is written in the project until I **Review and save**. See [The ontology](ontology.md).

Three to six types are plenty to start with.

### 5. Fill it

Two agents are ready to copy in **Agents**, once the project lists both plugins:

- **Fill my knowledge**, launched once on a workspace: it reads its docs and code, and my tools, and writes the first things, 40 at most unless I say otherwise.
- **Keep my knowledge**, which reads what waits and keeps what is worth keeping. **Set up**, under **Feeding**, has it start after my sessions end. See [The agent that writes](claude.md#the-agent-that-writes).

## The pages

**Knowledge** shows how many things there are of each type, the latest ones, the latest writes, and what waits for me:

- **contradictions**, where Claude learned something that says otherwise than a thing of the base;
- things that **no longer fit the ontology**, since I changed it;
- **suggestions** for the ontology;
- what waits for the agent to read, each of which I can leave out.

**Search** looks through every thing, by meaning and by words. The list of things narrows by type, and, without a search, to the contradictions or to what no longer fits.

A thing shows its title, its text, its fields, what it is related to, and **where it comes from**: who wrote it, when, in which session, and the sentence it was learned from. **Around it** draws what is one or two steps away, with the same in words beside.

### Writing myself

**Add** makes a new thing, or brings some from my tools. **Link** relates a thing to another, in the base or in my tools; only the relations the ontology allows are offered.

What I write is mine: Claude never changes it nor removes it. A thing Claude wrote becomes mine once I save it. When Claude learns otherwise, it writes its own and relates the two with `CONTRADICTS`; I settle it.

### Things of my tools

A type of the ontology may come from a tool: the issues of Linear, the merge requests of GitLab. Its things are copies: title, reference, address, state and labels, **never the text**, which stays in the tool. They follow the tool while Daive runs, within a minute.

They do not all come. One enters the base when something is related to it, when it is given a summary, or when I bring it with **Bring from my tools**. An issue that is closed stays: it is often what explains the rest.

### Undo

Each write is one line of **Latest writes**, whoever made it, and **Undo** puts back what was there before. For a session of Claude, I undo all it wrote at once.

An undo never crushes what came after: a thing changed since is left alone, and named. That includes a change made in Neo4j Browser. The latest 200 writes made on this machine can be undone, after a restart too: **Show more** goes back to them.

## Settings

| Setting | What it does |
|---|---|
| `url` | The HTTP address of my Neo4j. `http://localhost:7474` unless told otherwise. |
| `database` | The database of that Neo4j. `neo4j` unless told otherwise. |
| `user` | `neo4j` unless told otherwise. |
| `password` | In the vault. Required. |
| `embeddingsUrl` | The address of Ollama. `http://localhost:11434` unless told otherwise. |
| `embeddingsModel` | The model that compares by meaning, `embeddinggemma`. Another one computes the whole base again, in the background. |
| `writesAlone` | The addresses where Claude writes without asking me. Empty at first. Only I can fill it, a project cannot. See [Writing alone](claude.md#writing-alone). |
| `skipWorkspaces` | Workspaces whose sessions never feed the base, by name or by path. |

A project may fix the others in its `daive.config.ts`, so that a team shares one base:

```ts
plugins: [
  "@daive/plugin-agents",
  ["@daive/plugin-knowledge", { url: "https://neo4j.example.com", database: "team" }],
]
```

## What stays on this machine

| What | Where | How long |
|---|---|---|
| The things and their relations | My Neo4j | Until I remove them |
| The ontology | `knowledge/ontology.json` of the project, in git | |
| What was said in a session that waits to be read: my messages and what Claude said | A file of the plugin's data | Until it leaves the inbox |
| What each write changed, to undo it | Files of the plugin's data | The latest 200 writes |
| The draft of the ontology, its suggestions, how the base is fed | Files of the plugin's data | |

The files of the plugin's data are read by my account of this machine only.

Daive backs up nothing: see [Backups are mine](neo4j.md#backups-are-mine).

## When it does not work

| What the page says | What to do |
|---|---|
| Neo4j does not answer | Start it (`docker start daive-neo4j`). The page goes on by itself. |
| Neo4j refuses the password | Change it in the vault. Neo4j keeps the one it was first started with. |
| Neo4j answers, but it has no such database | Check `database`. Neo4j Community has one, `neo4j`. |
| This Neo4j does not compare by meaning | It is older than 5.18: everything works, but the search goes by words. |
| Ollama does not answer, or does not have the model | Start Ollama, then `ollama pull embeddinggemma`. Meanwhile the search goes by words. |
| The ontology does not read | Its file was changed by hand or by a merge. Daive never writes over it: put it right, and it is read again at once. Nothing is written in the base meanwhile. |
| The ontology has problems | It reads, but something in it does not hold: a relation to a type that is gone, two types of one name. **Fix the ontology** opens its editor. What the base holds is still there. |
| It may have been written | Neo4j took too long to answer. Daive never sends a write twice: look first. |
