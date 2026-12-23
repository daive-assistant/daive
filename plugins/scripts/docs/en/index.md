# Scripts

A script is a small TypeScript program of mine that ties things together: it reads targets and what the plugins keep, calls the functions of the plugins, launches agents and other scripts, asks Claude a question, and tells me what happened. I write it once; it then shows in the **Actions** menu of the targets it applies to, and each launch is a **run** I follow in **Runs**.

A script is not a session: nobody chats in it, and Claude is involved only where the script calls an agent or asks a question. Use an agent (the Agents plugin) when the work is Claude's judgment; use a script when the steps are mine and exact.

## Where scripts live

Each script is a folder of the project, `scripts/<name>/`, kept in git with the code: the team shares the scripts it writes.

| File | What it is |
|---|---|
| `script.json` | What the script is: its title, description, inputs, outputs, the targets it plugs onto, its time limit. |
| `script.ts` | Its program. Its default export is called once. |
| `tsconfig.json` | One committed line, `{ "extends": "../.types/<name>.json" }`, so that VS Code completes the script as the editor does. |

The folder may hold other files the script imports. In a sandbox, scripts are kept under the sandbox's home instead: it never writes in a project.

Beside the scripts, `scripts/.types/` holds what Daive generates for the editors (the types of `daive:core`, of the actions and of each plugin). It holds paths of this machine, so it ignores itself in git: it is never committed. A fresh clone has no `.types` until Daive has started once.

Daive's own bookkeeping (which scripts I approved, what each script keeps between its runs) stays in its folder of the project, never in git.

## What a script can do

- Run commands in the run's checkout (`git`, `npm`, anything installed).
- Read the targets Daive follows, such as merge requests.
- Read what the plugins keep of their services, such as every open merge request, without calling the service.
- Call the functions of the plugins, such as reading a merge request or adding a label. A write asks me first, unless the script declares it in `script.json` and I approved its folder.
- Launch an agent or another script as a step of its run, and wait for its end.
- Ask Claude one question, and read its answer as text or as checked JSON.
- Keep a small state between its runs, and notify me.

See [The functions](functions.md).

## A script is code with my rights

A script is not sandboxed. It is my code, run with my rights on my files and my network. Read [What a script may and may not do](limits.md) before letting an automation start one.

## Where to go next

- [My scripts and how they are written](scripts.md): the list, the files, `script.json`, a first script.
- [The editor](editor.md): the code, the functions explorer, the checks.
- [Try it before saving](test.md): **Test** runs what the editor shows, every write asking.
- [Dry runs](dry-runs.md): **Dry run** holds the writes through Daive and shows them; the script's own commands still run.
- [Create with Claude](with-claude.md): a draft Claude writes with me, beside the editor, and what it may touch.
- [The functions](functions.md): everything `daive:core` offers, and the functions and stores of the plugins.
- [Using a secret](secrets.md): a request with a token of mine, which the script never reads.
- [Automations and what runs alone](automations.md): when a script starts without me, and the writes it makes without asking.
- [What a script may and may not do](limits.md): the guards, and what they do not cover.
