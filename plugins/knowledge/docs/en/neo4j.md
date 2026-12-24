# In Neo4j

The base is an ordinary Neo4j database, mine, that I can open, query and move without Daive. This page says what is in it.

Daive speaks to it over HTTP (the Query API, port 7474), so that the password stays in the vault.

## What is in the database

Each thing is a node with two labels: `DaiveThing`, and its type.

```cypher
(:DaiveThing:Gotcha {title: "The pool is not drained on shutdown", …})
  -[:AFFECTS]->(:DaiveThing:Service {title: "billing", …})
```

| Property | What it is |
|---|---|
| `title`, `text`, `summary` | What it says. |
| The fields of its type | Under their own names. |
| `label`, `url`, `state`, `tags` | For a thing of my tools: its reference, its address, where it is, its labels. |
| `daive_id` | Its id. For a thing of my tools, its kind and its id there. |
| `daive_base`, `daive_key` | The key of the base it is in; that key and its id together, which is unique. |
| `daive_by`, `daive_at` | `me`, `claude` or `tool`, and when, in milliseconds. |
| `daive_session`, `daive_source`, `daive_quote` | The session it was written in, what it was learned from, and the sentence. |
| `daive_batch` | The write it belongs to. |
| `daive_trust` | Whether it was learned from what anybody may have written (`outside`). |
| `daive_kind`, `daive_target` | For a thing of my tools: which one. |
| `daive_words`, `daive_embedding`, `daive_embedded` | What the search uses: its words, its numbers, and the model that made them. Daive computes them again when they are missing. |

A relation has the name the ontology gives it, a `daive_id`, and the same proof. There is one of a name, from one thing to another.

Daive also makes one constraint, `daive_thing_key`, and one full-text index, `daive_words`, the first time it needs them.

**It touches nothing else.** Everything it reads and writes is on the nodes `DaiveThing` of its own base: other data in the same database stays as it is.

## Look at it in Neo4j Browser

**Neo4j Browser**, on the page, opens the one Neo4j serves, at `http://localhost:7474/browser/`. It asks for the user and the password itself: Daive gives them to no page. It connects through port 7687.

```cypher
// What is around a service
MATCH (s:Service {title: "billing"})-[r]-(n) RETURN s, r, n

// What Claude wrote in the last week
MATCH (n:DaiveThing {daive_by: "claude"})
WHERE n.daive_at > timestamp() - 7 * 24 * 3600 * 1000
RETURN labels(n), n.title, n.daive_source ORDER BY n.daive_at DESC

// The things related to nothing
MATCH (n:DaiveThing) WHERE NOT (n)--() RETURN labels(n), n.title
```

### Changing it there

I may. Daive reads what is there, and an undo leaves alone what I changed by hand.

- A title or a text changed by hand is found by its new words and its new meaning after a minute or so. One that I only shortened or erased is still found by its old words too, until I save the thing in Daive.
- A property changed by hand does not change who wrote the thing: one Claude wrote may still be changed by Claude. `SET n.daive_by = "me"` makes it mine, and so does saving it on its page.
- A node I create there is not a thing of the base: it has no key, and Daive does not show it. **Add** makes one.
- A label or a property I add there is mine alone: a thing removed in Daive then undone comes back without its other labels, and a date comes back as a text.
- A thing I related by hand to a node of my own cannot be removed from Daive until I remove that relation.

## One database for several

The key of the base (`base`, in the [ontology](ontology.md#base)) tells the things of one project from those of another.

- **Two projects, one database**: each has its own key, and they do not mix on any page nor in any search. One exception: a Cypher query that does not name the base (`{daive_base: $base}`) sees them all. When a project must not see another's things, it takes another database, or another Neo4j. Neo4j Community has a single database: a second container then, on other ports.
- **Several people, one base**: the same `ontology.json`, through git, and the same address. Each one's Daive has the password in its own vault. Everyone sees the same things.

What to know when it is shared:

- `me` is whoever wrote it: the base does not say which of us. Nobody's Claude changes it.
- A write is undone from the Daive that made it: the list of the latest writes stays on each machine.
- Two of us who write on the same thing at once never write over each other: the second is told that it changed, and tries again.
- The inbox is each one's own: my sessions wait for my agent, on my machine.
- When the ontology changes, the others have it once they pulled it. Until then, a renamed type reads for them as one the ontology does not have.
- All use the same `embeddingsModel`: with two models, each Daive would compute again what the other one just did.
- Outside of this machine, the address must be `https`.

## Backups are mine

What I and Claude wrote is in Neo4j only. Daive keeps no copy: its files hold the latest writes, to undo them, and nothing more. The ontology is in git.

With the container of the first page, a copy of the whole base is:

```sh
docker stop daive-neo4j
docker run --rm -v daive-neo4j:/data -v "$PWD":/backups neo4j:community \
  neo4j-admin database dump neo4j --to-path=/backups
docker start daive-neo4j
```

It writes `neo4j.dump` in the current folder; `neo4j-admin database load` puts one back, the container stopped too. Another Neo4j has its own ways, and a database a team shares deserves a copy that is made by itself.

## Leaving

To empty one base and leave the rest of the database alone:

```cypher
MATCH (n:DaiveThing {daive_base: "shop-4f7a2c"}) DETACH DELETE n
```

Nothing undoes this one. To remove everything, `docker rm -f daive-neo4j`, then `docker volume rm daive-neo4j`.
