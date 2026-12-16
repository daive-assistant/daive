# Daive

A local web app around Claude Code, built from plugins. A project lists its plugins in `daive.config.ts`; the `daive` command serves the app on `127.0.0.1` only.

This repository is at its first milestone: the skeleton. It holds the three packages, the plugin mechanism, the web shell and one example project. Sessions with Claude Code come next.

## Requirements

- Node 22.18 or later (it runs the TypeScript sources directly)
- pnpm 11.9

## Try it

```bash
pnpm install
```

```bash
pnpm sandbox
```

The sandbox runs `examples/hello` on a temporary home and on ports of its own, and prints its address. It shows the shell, the `Hello` page and the answer of its call to the server.

## Packages

| Package | What it is |
|---|---|
| `@daive/sdk` | What a plugin is written with: contracts, i18n, UI components, server and web helpers |
| `@daive/core` | `defineConfig`, the server, the web shell and its build, the `daive` command |
| `@daive/sandbox` | The sandbox entry and `TestApp`, for a plugin's tests |

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

## License

See [LICENSE](LICENSE).
