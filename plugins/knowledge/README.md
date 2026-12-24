# @daive/plugin-knowledge

What I know of my work, kept as a graph in a Neo4j of my own: services, decisions, pitfalls, and the issues and changes they came from. I say which types of things matter, an agent of mine fills the base after my sessions, and every session can ask it before it starts from nothing.

This is an early version, not published yet: what it offers may change. macOS and Linux, Node 22.18 or later.

It needs a Neo4j I run myself, and reaches it with a password that stays in Daive's vault. The search by meaning uses a model on this machine, through Ollama. What a session reads of the base goes to Claude: see [What leaves my machine](docs/en/claude.md#what-leaves-my-machine). A project lists the plugin in its `daive.config.ts`, with `@daive/plugin-agents` for the agent that writes.

## Documentation

- [This plugin's](docs/en/index.md)
- [The ontology](docs/en/ontology.md)
- [Claude and the base](docs/en/claude.md)
- [In Neo4j](docs/en/neo4j.md)
- [The sandbox](docs/en/sandbox.md)

## License

MIT
