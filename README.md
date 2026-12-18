# Daive

A local web app around Claude Code, built from plugins. A project lists its plugins in `daive.config.ts`; the `daive` command serves the app on `127.0.0.1` only.

This repository holds the three packages, the plugin mechanism, the web shell, sessions with Claude Code, a store for what a plugin reads from an outside service, events, notifications, agents, scripts and automations, and three example projects: `hello`, `gitlab` and `team`.

## Requirements

- macOS or Linux. Windows is not supported.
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

## A project of my own

The packages are not published yet. Until they are, a project of my own lives beside a clone of this repository, in a folder and a git repository of its own, and depends on the clone by links:

```json
{
  "name": "my-project",
  "private": true,
  "type": "module",
  "dependencies": {
    "@daive/core": "link:../daive/packages/core",
    "@daive/plugin-agents": "link:../daive/plugins/agents",
    "@daive/plugin-gitlab": "link:../daive/plugins/gitlab",
    "@daive/plugin-scripts": "link:../daive/plugins/scripts"
  },
  "devDependencies": {
    "@daive/sandbox": "link:../daive/packages/sandbox"
  }
}
```

Beside it, a `daive.config.ts` that lists the plugins (the one of [`examples/team`](examples/team/daive.config.ts) is a start) and a `.gitignore` with `node_modules/`, `.daive/`, `.daive-dev.json` and `.daive-sandbox.json`: Daive refuses to start while git would commit its state. Run `pnpm install` in the clone, then in the project.

```bash
pnpm exec daive sandbox --seed ready
```

shows the project on a made-up world, with a scripted Claude Code, and touches nothing of mine.

```bash
pnpm exec daive start
```

runs it for real, with the real Claude Code. It keeps this machine's state and secrets in `.daive/`, and what I write (`agents/`, `scripts/`) in the project, to commit. GitLab's address and token are set in **Settings › Plugins › GitLab**; writing on GitLab stays off until I allow it there. `daive dev` does the same and starts the server again as the clone's sources change.

A plugin of my own lives in such a project, under `plugins/`. The project then also lists what the plugin imports (`@daive/sdk`, `effect`, `react`), each linked to the very copy the clone holds: Daive refuses a project with two. [Write a plugin](website/src/content/docs/docs/guides/start.mdx) builds one, with the whole `package.json`.

## What leaves my machine

Daive runs on my machine and answers on `127.0.0.1` only, but a session is Claude Code: what it reads goes to Claude Code, and so to Anthropic. With the GitLab plugin, that is the content of the merge requests I launch something on, or that a session or a script's question reads: titles, descriptions, commit titles, discussions, names of people, failed jobs, and the code a session reads or changes. **It goes as it is: Daive hides nothing of it**, neither names nor secrets someone pasted there. See [the plugin's docs](plugins/gitlab/docs/en/index.md#what-leaves-my-machine).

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

## Release

The six packages (`packages/*`, `plugins/*`) share one version, set in their `package.json` and the root's. From `main`, as it is on GitHub:

```bash
pnpm release --dry-run
```

runs every check, packs the packages, proves the archives in projects outside the repository, and says what would be published, in which order and under which tag. It publishes nothing. Then, once `npm login` is done,

```bash
pnpm release
```

does it all again and publishes those very archives. A version with a prerelease goes under the tag it names (`0.1.0-alpha.0`: `alpha`), any other under `latest`. If it stops part way, the same command carries on where it stopped.

## License

See [LICENSE](LICENSE).
