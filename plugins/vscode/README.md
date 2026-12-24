# @daive/plugin-vscode

Every file Claude touches opens in my VS Code at the right line, in its own window or beside the conversation, with an extension that says why each line is there.

This is an early version: what it offers may change from one release to the next. macOS and Linux, Node 22.18 or later. Windows is not handled.

It opens my own VS Code (or Cursor, VS Code Insiders, VSCodium) with its command line, and, once I add it, installs a small extension in it. Beside the conversation it serves VS Code to the page with [code-server](https://github.com/coder/code-server), which I install myself. It downloads nothing. The extension reads the lines Claude wrote and 400 characters of what it said about each: see [What leaves my machine](https://github.com/daive-assistant/daive/blob/main/plugins/vscode/docs/en/index.md#what-leaves-my-machine). A project lists the plugin in its `daive.config.ts`.

## Documentation

- [Daive's documentation](https://daive-assistant.github.io/daive/docs/)
- [This plugin's](https://github.com/daive-assistant/daive/blob/main/plugins/vscode/docs/en/index.md)
- [The repository](https://github.com/daive-assistant/daive/tree/main/plugins/vscode), where issues are tracked

## License

MIT

<!-- trial of the CI -->
