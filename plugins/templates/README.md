# @daive/plugin-templates

Rich views I write in React with Claude, in Daive: a board, a report, a table. They take inputs, read what one of my scripts gives, and show in a conversation or in an HTML file. A template can also give a text in Markdown, for the next step of a workflow or for a script.

This is an early version: what it offers may change from one release to the next. macOS and Linux, Node 22.18 or later.

A template is a folder of my project, `templates/<name>/`, in git. A project lists the plugin in its `daive.config.ts`, with `@daive/plugin-scripts`, which it needs. It brings its own compiler: there is nothing to configure.

## Documentation

- [Daive's documentation](https://daive-assistant.github.io/daive/docs/)
- [This plugin's](https://github.com/daive-assistant/daive/blob/main/plugins/templates/docs/en/templates.md)
- [The repository](https://github.com/daive-assistant/daive/tree/main/plugins/templates), where issues are tracked

## License

MIT
