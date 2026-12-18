# @daive/core

Daive's server, its web interface and the `daive` command: a local web app around Claude Code, built from plugins.

This is an early version: what it offers may change from one release to the next. macOS and Linux, Node 22.18 or later.

A project installs it with the plugins it wants, and lists them in its `daive.config.ts`:

```ts
import { defineConfig } from "@daive/core"

export default defineConfig({
  name: "my-project",
  plugins: ["@daive/plugin-agents", "@daive/plugin-gitlab"],
})
```

`daive start` then serves the app on `127.0.0.1` only, with the real Claude Code; `daive sandbox` shows the project on a made-up world, with a scripted one (it needs `@daive/sandbox`).

## Documentation

- [Daive's documentation](https://daive-assistant.github.io/daive/docs/)
- [The repository](https://github.com/daive-assistant/daive/tree/main/packages/core), where issues are tracked

## License

MIT
