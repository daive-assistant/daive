# Daive

A local web app around Claude Code, built from plugins. A project lists its plugins in `daive.config.ts`; the `daive` command serves the app on `127.0.0.1` only.

This repository holds the three packages, the plugin mechanism, the web shell, sessions with Claude Code, a store for what a plugin reads from an outside service, events, notifications, agents, scripts and automations, and example projects, `hello`, `gitlab`, `github` and `team` among them.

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

`pnpm sandbox:github` does the same with `examples/github` and a fake GitHub: pull requests, their pages, and issues.

```bash
pnpm sandbox:team
```

This one runs `examples/team`: the GitLab, agents and scripts plugins, with a fake GitLab and a scripted Claude Code. It shows the agents I write (`agents/<name>.json` in a project) and the scripts (`scripts/<name>/`), launched on a merge request by me or by an automation when an event happens; a script that launches an agent; « Ready for review », which reads what Daive keeps of GitLab, then labels and comments without asking because I approved the writes it declares, and asks before the reviewer it does not declare; a script written with Claude beside the editor and tried with **Test** before it is saved; and the card that asks before a review is posted.

Daive is opened through the link its command prints at start (its address followed by `#access=<token>`): a bare address, typed by hand, is refused for anything but a plain read, because every request that changes something needs the token of this run of `daive`. Open the printed link again after a restart.

## A project of my own

The packages are on npm, in an early version: what they offer may change from one release to the next.

The command `daive` ([daive-cli](https://github.com/daive-assistant/daive-cli), in Go) makes a project step by step: its plugins, their addresses, and the vault with its bridge and the first keys. It goes in `~/.local/bin`, which must be on the `PATH`:

```bash
mkdir -p ~/.local/bin && curl -fsSL "https://github.com/daive-assistant/daive-cli/releases/latest/download/daive_$(uname -s)_$(uname -m).tar.gz" | tar -xz -C ~/.local/bin daive
```

```bash
daive new my-project
```

In a project, `daive dev` and `daive start` (`--port` picks the port) run it. The same by hand: a project is a folder and a git repository of its own:

```bash
mkdir my-project && cd my-project && git init && pnpm init
```

```bash
pnpm add @daive/core @daive/plugin-agents @daive/plugin-gitlab @daive/plugin-scripts
```

```bash
pnpm add --save-dev @daive/sandbox
```

Then write a `daive.config.ts` that lists the plugins (the one of [`examples/team`](examples/team/daive.config.ts) is a start) and a `.gitignore` with `node_modules/`, `.daive/`, `.daive-dev.json` and `.daive-sandbox.json`: Daive refuses to start while git would commit its state.

```bash
pnpm exec daive sandbox --seed ready
```

shows the project on a made-up world, with a scripted Claude Code, and touches nothing of mine.

```bash
pnpm exec daive start
```

runs it for real, with the real Claude Code. It keeps this machine's state in `.daive/`, my secrets there too, encrypted with a passphrase I type once per start, and what I write (`agents/`, `scripts/`) in the project, to commit. GitLab's address and token are set in **Settings › Plugins › GitLab**; writing on GitLab stays off until I allow it there.

A plugin of my own lives in such a project, under `plugins/`. The project then also lists what the plugin imports (`@daive/sdk`, `effect`, `react`), at the versions Daive has: it refuses a project with two copies of one. [Write a plugin](website/src/content/docs/docs/guides/start.mdx) builds one, with the whole `package.json`.

## What leaves my machine

Daive runs on my machine and answers on `127.0.0.1` only, but a session is Claude Code: what it reads goes to Claude Code, and so to Anthropic. With the GitLab plugin, that is the content of the merge requests I launch something on, or that a session or a script's question reads: titles, descriptions, commit titles, discussions, names of people, failed jobs, and the code a session reads or changes. **It goes as it is: Daive hides nothing of it**, neither names nor secrets someone pasted there. See [the plugin's docs](plugins/gitlab/docs/en/index.md#what-leaves-my-machine).

With the Linear plugin, the issues I launch something on, or that a session or a script's question reads, go the same way: key, title, description, state, labels, project and cycle, links, and the names of the assignee and of the people who commented, as they are. The issues it copies stay on this machine, and what I write leaves for Linear only. See [its docs](plugins/linear/docs/en/index.md#what-leaves-my-machine).

With the Notion plugin, the pages I have shown to Claude, and those I let it read with a card, go the same way: title, properties, text, comments and the names of the people in them, as they are. What it copies stays on this machine, and what I write leaves for Notion only. A Notion connector of claude.ai, if my sessions have one, is a second access that these rules do not cover. See [its docs](plugins/notion/docs/en/index.md#what-leaves-my-machine).

With the Slack plugin, what is written in a channel I follow goes to Anthropic each time the agent I chose reads it, names included, and so do the threads a session or a script's question reads; a direct message never does. Daive writes no message in a file of its own, but Claude Code keeps on this machine the conversations that read them, and the brief and the replies Claude proposes are in the plugin's data and in the runs. What I send leaves for Slack only.

With the Knowledge plugin, what a session reads of my knowledge base goes the same way, and so does what was said in the sessions that ended, read again by the agent of mine that writes the base. The base itself is in a Neo4j of my own, and the words the search compares go to a model on this machine, unless I give another address. See [its docs](plugins/knowledge/docs/en/claude.md#what-leaves-my-machine).

## Secrets

My tokens are in a vault, a process of its own that makes the requests that need them. No plugin, no script and not Claude read a value: they name a secret, and it leaves only for the addresses I accepted. See [Secrets](website/src/content/docs/docs/concepts/secrets.mdx), and what it does not cover.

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
| `@daive/plugin-github` | My open pull requests, those I review and my issues, read from GitHub or a GitHub Enterprise server, with notifications; five operations for Claude and the functions my scripts call, each write off until I allow it and asking first. See [its docs](plugins/github/docs/en/index.md). |
| `@daive/plugin-agents` | The agents I write, launched on a target by me or by an automation. See [its docs](plugins/agents/docs/en/index.md). |
| `@daive/plugin-scripts` | The scripts I write, alone or with Claude: TypeScript programs that read targets and the plugins' stores, call the plugins' functions (a write asks, unless the script declares it and I approved it) and launch agents. See [its docs](plugins/scripts/docs/en/index.md). |
| `@daive/plugin-linear` | The issues of my Linear teams, copied and kept current with a personal API key, sorted by what happens to them in Daive; my views, five operations for Claude and the functions my scripts call, each write off until I allow it and asking first. See [its docs](plugins/linear/docs/en/index.md). |
| `@daive/plugin-notion` | My Notion databases, views and pages: Claude reads those I show it and proposes writes, each off until I allow it and asking first; I am told when a page changes while it works on it, and I write notes into my database without leaving Daive. See [its docs](plugins/notion/docs/en/index.md). |
| `@daive/plugin-slack` | What happens in my Slack channels, as it happens, read with a Slack app of my own; on a channel I follow, an agent of mine keeps a brief up to date and proposes replies, which only I send. See [its docs](plugins/slack/docs/en/index.md). |
| `@daive/plugin-knowledge` | What I know of my work, as a graph in a Neo4j of my own: I describe the types of things that matter, an agent of mine keeps what my sessions taught, and every session can ask it. Each write asks me until I trust the address of the base. See [its docs](plugins/knowledge/docs/en/index.md). |
| `@daive/plugin-vault` | Bridges from Daive's vault to where my secrets already are (Infisical): a value is read when a request needs it, and never written on this machine. See [its docs](plugins/vault/docs/en/index.md). |
| `@daive/plugin-browser` | A web page Claude reads, clicks and types in, live beside the conversation, in a browser of its own (agent-browser, on the Chrome of this machine) that I can take over; outside my machine and the sites I trust, each gesture asks. See [its docs](plugins/browser/docs/en/index.md). |
| `@daive/plugin-vscode` | Every file Claude touches opens in my VS Code at the line it wrote, in its own window or beside the conversation (with code-server, which I install), with an extension that says why each line is there. Nothing leaves the machine. See [its docs](plugins/vscode/docs/en/index.md). |
| `@daive/plugin-workflows` | A job I did once, step by step, on real data, kept as a workflow in git: a tree of steps that launches my actions and calls the plugins' functions (a write asks me every time), waits for a state, repeats, asks me, and picks up again after a restart. See [its docs](plugins/workflows/docs/en/index.md). |
| `@daive/plugin-multiplex` | Every session and run at work on one wall of tiles that never moves by itself, each keeping its seat; a digit opens one, from any page with `⌥`. Nothing leaves the machine. See [its docs](plugins/multiplex/docs/en/index.md). |
| `@daive/plugin-schedules` | What runs at a time (an agent, a script, a new session with its message), every few minutes, day or week, written in a form, a sentence or with Claude, each schedule a file kept in git and turned on for this machine only by me. See [its docs](plugins/schedules/docs/en/index.md). |
| `@daive/plugin-loops` | Claude starts over, round after round, until a check I chose and Daive runs says it is done; it asks me when it stops getting better or reaches a bound (rounds, hours of work, dollars). I start one from its page, and keep in git those I start often. See [its docs](plugins/loops/docs/en/loops.md). |
| `@daive/plugin-skills` | My Claude Code skills, my workspaces' and my plugins': I see them, write them alone or with Claude, call them with `/`, and make one an agent (needs Agents). See [its docs](plugins/skills/docs/en/skills.md). |
| `@daive/plugin-mcp-tools` | My scripts Claude can call during a session: I promote a script, say when to use it, and choose who has it; each call is a run of the script (needs Scripts). See [its docs](plugins/mcp-tools/docs/en/mcp-tools.md). |
| `@daive/plugin-templates` | Rich views I write in React, alone or with Claude, fed by my scripts, shown in a conversation or exported as an HTML file; and texts in Markdown for the next step of a workflow (needs Scripts). See [its docs](plugins/templates/docs/en/templates.md). |
| `@daive/plugin-pages` | My own pages in Daive, written with Claude: a form that launches one of my scripts and shows its result, or a view of what one reads; opened from the menu or from a target (needs Scripts and Templates). See [its docs](plugins/pages/docs/en/pages.md). |
| `@daive/plugin-stores` | My own data in Daive: a store of items shaped by one of my schemas, with a list I filter, a form and a page I arrange, in the menu; its items are targets of my actions, and my scripts and Claude read and write them, asking me first. See [its docs](plugins/stores/docs/en/stores.md). |

## Checks

```bash
pnpm check         # lints, typechecks, tests and builds what your branch touches
pnpm check --all   # everything
```

## Release

The packages (`packages/*`, `plugins/*`) share one version, set in their `package.json` and the root's. Once the commit that changes it is on `main`, its tag releases it:

```bash
git tag v0.3.0
git push origin v0.3.0
```

`.github/workflows/release.yml` then checks that the tag names the packages' version and is on `main`, runs the whole CI on it, publishes the archives the CI has proven, and makes the GitHub release with its notes. A version with a prerelease goes under the tag it names (`0.1.0-alpha.0`: `alpha`), any other under `latest`. If it stops part way, run its failed jobs again: what npm already has is left as it is.

npm knows the workflow by itself ([trusted publishing](https://docs.npmjs.com/trusted-publishers)): there is no token to keep. Each package says so once, with npm 11.15 or later, from an account with two-factor authentication; npm forgets it when nothing is published in the next two days:

```bash
for name in $(jq -r 'select(.private != true).name' packages/*/package.json plugins/*/package.json); do
  npx npm@11 trust github "$name" --file release.yml --repo daive-assistant/daive --allow-publish --yes
  sleep 2
done
```

npm only takes this for a package it already has, so the first version of a new package is published by hand, before the tag, from `main` as it is on GitHub and once `npm login` is done:

```bash
pnpm release --dry-run   # every check, and what would be published: sends nothing
pnpm release             # the same, then publishes
```

By hand, the few test files that fail in the whole run are run again by themselves, twice at most: those that then pass are named at the end, to be repaired; one that keeps failing stops the release.

## License

See [LICENSE](LICENSE).
