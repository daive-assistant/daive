# Daive

A local web app around Claude Code, built from plugins. A project lists its plugins in `daive.config.ts`; the `daive` command serves the app on `127.0.0.1` only.

This repository holds the three packages, the plugin mechanism, the web shell, sessions with Claude Code, a store for what a plugin reads from an outside service, events, notifications, agents and automations, and three example projects: `hello`, `gitlab` and `team`.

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

```bash
pnpm sandbox:gitlab
```

This one runs `examples/gitlab` against a fake GitLab: a list of merge requests, their pages, and cues (`daive happen pipeline-fails` from `examples/gitlab`) that make something happen and tell you.

```bash
pnpm sandbox:team
```

This one runs `examples/team`: the GitLab plugin and the agents plugin, with a fake GitLab and a scripted Claude Code. It shows the agents I write (`agents/<name>.json` in a project), launching one on a merge request, automations that launch an agent when an event happens, and the card that asks before a review is posted.

## Packages

| Package | What it is |
|---|---|
| `@daive/sdk` | What a plugin is written with: contracts, i18n, UI components, server and web helpers |
| `@daive/core` | `defineConfig`, the server, the web shell and its build, the `daive` command |
| `@daive/sandbox` | The sandbox entry and `TestApp`, for a plugin's tests |

## Plugins

| Plugin | What it does |
|---|---|
| `@daive/plugin-gitlab` | My open merge requests and those I review, read from GitLab, with notifications. See [its docs](plugins/gitlab/docs/en/index.md). |
| `@daive/plugin-agents` | The agents I write, launched on a target by me or by an automation. See [its docs](plugins/agents/docs/en/index.md). |

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

## License

See [LICENSE](LICENSE).
