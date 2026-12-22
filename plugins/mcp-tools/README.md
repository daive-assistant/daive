# @daive/plugin-mcp-tools

My scripts Claude can call during a session: I promote a script, say when to use it, and choose who has it.

**MCP Tools**, in the menu, promotes a script of `@daive/plugin-scripts`, which it needs. The code stays in Scripts. The MCP Tool is what Claude reads to call it: its name, its description, a sentence per parameter, whether it acts outside, whether it asks me at every call, and whether all my sessions have it or only the actions that name it.

Every call is a run of the script, with its page, its log, its approval and its cards. A tool that acts outside asks me at every call; a script that is not as I approved it asks me before it starts.

Each MCP Tool is a file of the project, in git: `mcp-tools/<name>.json`. One that a `git pull` brings, or changes, reaches no session until I accept it on this machine.

## License

MIT
