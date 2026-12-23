# @daive/plugin-vault

Bridges from Daive's vault to where my secrets already are. The first one is Infisical, on their cloud or on my own server.

This is an early version: what it offers may change from one release to the next. macOS and Linux, Node 22.18 or later.

The vault itself is Daive's: it holds my tokens and makes the requests that need them, so that no plugin, no script and not Claude ever read a value. With a bridge, a value is read from Infisical when it is needed, stays in memory and is never written on this machine. A project lists the plugin in its `daive.config.ts`.

## Documentation

- [This plugin's](docs/en/index.md)
- [Daive's documentation](https://daive-assistant.github.io/daive/docs/)

## License

MIT
