# @daive/plugin-workflows

Workflows for Daive: a job I do once, step by step, on real data, that Daive keeps as a recipe.

This is an early version: what it offers may change from one release to the next. macOS and Linux, Node 22.18 or later.

A workflow is a file of the project, `workflows/<name>.json`, kept in git: a tree of steps (an action, a function, a question, an `if`, steps in parallel, a step for each item of a list, a step repeated until a condition holds, a wait), whose values flow from one step to the next by references such as `{{ review.findings }}`. It can wait for a state, repeat a few times, ask me, and pick up again after a restart: what was cut asks me before it goes on, and a write that may have left is never sent again in silence. A project lists the plugin in its `daive.config.ts`. It works with the plugins that bring what its steps call: my agents (`@daive/plugin-agents`), my scripts, and a plugin's functions, such as GitLab's.

This plugin is private to the repository for now: it is not published.

## Documentation

- [Daive's documentation](https://daive-assistant.github.io/daive/docs/)
- [This plugin's](https://github.com/daive-assistant/daive/blob/main/plugins/workflows/docs/en/index.md)
- [The repository](https://github.com/daive-assistant/daive/tree/main/plugins/workflows), where issues are tracked

## License

MIT
