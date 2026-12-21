# @daive/sdk

What a Daive plugin is written with: contracts, i18n, interface components, and the server and web helpers.

This is an early version: what it offers may change from one release to the next. macOS and Linux, Node 22.18 or later.

It has no main entry: a plugin imports `@daive/sdk/plugin`, its handle (`definePlugin`, in its `src/shared/plugin.ts`, which every side is written with), then `@daive/sdk/server`, `@daive/sdk/web`, `@daive/sdk/ui`, `@daive/sdk/ui/content`, `@daive/sdk/contracts`, `@daive/sdk/i18n`, `@daive/sdk/i18n/react` and `@daive/sdk/sandbox`.

[Write a plugin](https://daive-assistant.github.io/daive/docs/guides/start/) builds one, step by step.

## Documentation

- [Daive's documentation](https://daive-assistant.github.io/daive/docs/)
- [The repository](https://github.com/daive-assistant/daive/tree/main/packages/sdk), where issues are tracked

## License

MIT
