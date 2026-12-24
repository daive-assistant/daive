# The sandbox

`pnpm sandbox:knowledge`, from this repository (or `pnpm exec daive sandbox --seed ready` from `examples/knowledge`), runs the plugin against a **fake Neo4j** and a **fake model**: one server on `127.0.0.1` that answers as Neo4j's Query API and as Ollama. Claude Code is scripted. Nothing leaves the machine, and no real Neo4j, model or password is involved.

The base is that of a team whose app invoices its customers: its services, what was decided, what went wrong, and the issues of the fake Linear they are about.

## Seeds

- `ready`: the base is connected and was lived in. One thing contradicts what I wrote, one no longer fits the ontology, and one was learned from outside. A suggestion waits for me, and a session and a note wait for the agent **Keep my knowledge**, which is there. The address of the fake is trusted: Claude writes there without asking.
- `empty`: the plugin is left to be connected.

## Cues

A cue has something happen. Run one from the Devtools, or with `daive happen <cue>` from the project.

| Cue | What happens |
|---|---|
| `session-teaches` | The agent reads what waits, writes a pitfall and a decision, relates them to a service, and empties the inbox. |
| `neo4j-down` | Neo4j stops answering. The page says so within 30 seconds, and nothing is lost. |
| `neo4j-up` | It answers again, and the page goes on by itself. |

To see the cards, I take the address out of **Where Claude writes without asking**, in the settings, before `session-teaches`: each write then waits for me.

## Conversations

`/conversation <name>` in a session plays one.

- `asks-the-base`: a session asked why a customer pays twice searches in French, finds a pitfall written in English, reads what is around it, asks a count in Cypher, and answers with where it comes from.
- `keeps-the-base`: what the agent plays when it runs.
- `writes-the-ontology`: what **Create with Claude** plays beside the editor. It adds a type and a relation to the draft, which I save or not.

## What the fake does not do

- It reads no Cypher. It knows the statements of the plugin by their names, and two free queries by their text: any other `knowledge_query` that only reads is refused, with the two it knows. One that writes is refused as Neo4j refuses it.
- Its model knows a few words that mean the same, in English and in French, and no more. What is close there says nothing of what a real model finds close.
- It has no Neo4j Browser.

## In tests

`SandboxTestApp({ project, seed: "ready" })` of `@daive/sandbox/testing` runs the same sandbox in the test's process, on a temporary home: `plugins/knowledge/test/sandbox.team.test.ts` goes through the whole journey on `examples/knowledge`.

`plugins/knowledge/test/fake.test.ts` holds one conversation with the fake, with every statement of the plugin. The same one is held with a real Neo4j when there is one to throw away, and both must answer the same:

```sh
DAIVE_TEST_NEO4J=http://neo4j:<password>@127.0.0.1:7474 pnpm --filter @daive/plugin-knowledge try:neo4j
```

With `DAIVE_TEST_OLLAMA=http://127.0.0.1:11434` too, the embeddings are those of a real model.
