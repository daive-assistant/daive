# Daive

A local web app around Claude Code, built from plugins. A project lists its plugins in `daive.config.ts`; the `daive` command serves the app on `127.0.0.1` only.

This repository holds the three packages, the plugin mechanism, the web shell, sessions with Claude Code, a store for what a plugin reads from an outside service, events, notifications, agents, scripts and automations, and three example projects: `hello`, `gitlab` and `team`.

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

The sandbox runs `examples/hello` on a temporary home and on ports of its own, and prints the link that opens it. It shows the shell, the `Hello` page and the answer of its call to the server.

```bash
pnpm sandbox:gitlab
```

This one runs `examples/gitlab` against a fake GitLab: a list of merge requests, their pages, and cues (`daive happen pipeline-fails` from `examples/gitlab`) that make something happen and tell you.

```bash
pnpm sandbox:team
```

This one runs `examples/team`: the GitLab, agents and scripts plugins, with a fake GitLab and a scripted Claude Code. It shows the agents I write (`agents/<name>.json` in a project) and the scripts (`scripts/<name>/`), launched on a merge request by me or by an automation when an event happens; a script that launches an agent; « Ready for review », which reads what Daive keeps of GitLab, then labels and comments without asking because I approved the writes it declares, and asks before the reviewer it does not declare; a script written with Claude beside the editor and tried with **Test** before it is saved; and the card that asks before a review is posted.

Daive is opened through the link its command prints at start (its address followed by `#access=<token>`): a bare address, typed by hand, is refused for anything but a plain read, because every request that changes something needs the token of this run of `daive`. Open the printed link again after a restart.

## Packages

| Package | What it is |
|---|---|
| `@daive/sdk` | What a plugin is written with: contracts, i18n, UI components, server and web helpers |
| `@daive/core` | `defineConfig`, the server, the web shell and its build, the `daive` command |
| `@daive/sandbox` | The sandbox entry and `TestApp`, for a plugin's tests |

## Plugins

| Plugin | What it does |
|---|---|
| `@daive/plugin-gitlab` | My open merge requests and those I review, read from GitLab, with notifications; the functions my scripts read and write them with, each write off until I allow it. See [its docs](plugins/gitlab/docs/en/index.md). |
| `@daive/plugin-agents` | The agents I write, launched on a target by me or by an automation. See [its docs](plugins/agents/docs/en/index.md). |
| `@daive/plugin-scripts` | The scripts I write, alone or with Claude: TypeScript programs that read targets and the plugins' stores, call the plugins' functions (a write asks, unless the script declares it and I approved it) and launch agents. See [its docs](plugins/scripts/docs/en/index.md). |

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

## License

See [LICENSE](LICENSE).
