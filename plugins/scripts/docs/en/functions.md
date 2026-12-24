# The functions

A script imports what it needs from `daive:core`; its default export also receives the same functions as its second argument.

```ts
import { $, notify } from "daive:core"

export default async function (input: { branch: string }, daive) {
  const log = await $`git log --oneline -5 ${input.branch}`
  await notify({ title: "Last commits read" })
  return { log: log.split("\n") }
}
```

## daive:core

**Its context**

| Name | What it is |
|---|---|
| `input` | Its inputs, by name (the first argument of its default export). |
| `target` | The target it was launched on, or `null`. |
| `cwd` | The run's checkout. |
| `pageRun` | Why one of [my pages](../../../pages/docs/en/pages.md#refresh) launched it for its data: `{ reason: "open" \| "refresh", force }`, or `null` for any other run. |
| `log(...)` | Writes a line to the run's log. |

**Commands.** They run in the script's own process, in `cwd`, with its environment. They are not Daive's.

| Name | What it does |
|---|---|
| `exec(command, args, options?)` | Runs a command with no shell and resolves how it ended (`code`, output). It never rejects for its exit code. |
| `` $`...` `` | The same, written as a template: each `${value}` is one argument (an array, one per element), so a value is never read as shell syntax. Resolves its output; rejects with a `CommandError` on a non-zero code unless `.nothrow()`. `.lines()` and `.json()` read the output. |
| `` git`...` `` and `git(...)` | `git` in the checkout. |

**Daive**

| Name | What it does |
|---|---|
| `notify({ title, body?, level?, href? })` | Tells me, as a notification of the kind "Message from a script" (which I can turn off in Settings). `href` is a page of Daive or a web address; by default, the run's page. |
| `recordEvent(name, inputs)` | Records one of my events (Tooling › Events), its fields given by name. My automations may start on it and pass its fields on. Rejects, saying why, when I declared no such event or when a field is missing, unknown or of another type. |
| `actions.list()` | The actions Daive can launch now. |
| `actions.launch(action, { targets, inputs })` | Launches an action as a step of this run and resolves its run at once. The child is planned without a dialog (my launch of the script was the confirmation), shows under this run, and may do no more than this run. A launch that lacks something (an input, a free target) rejects with what it lacks, in English. |
| `scripts.run(name, input, { targets })` | Runs another script as a step, waits, and resolves its outputs. Rejects when it did not succeed. A script may not run itself, not even through another script. Waits 600 s at most (`timeout`). |
| `runs.get(id)` | A run as it stands now. |
| `isEnded(run)` | Whether a run has ended: succeeded, failed or cancelled. An interrupted run has not. |
| `runs.wait(id, { timeout })` | Waits for the end of a run, 600 s at most (the default). A run that waits for me keeps the script waiting, and that time is not counted against the script's own limit (24 hours at most in all, see the limits of [Writing a script](scripts.md)). A script cannot wait for its own run, nor for a run it is a step of. |
| `targets.kinds()` | The kinds of target Daive knows, with their views and filters. |
| `targets.list({ kind, view?, filter?, stage?, limit? })` | The targets of a kind Daive follows, narrowed by a view, a filter or a stage. 100 by default, 500 at most. |
| `targets.get(reference)` | The target a reference or a web address names (`team/api!42`), or `null`. |
| `stores.list / get / rows / count / refresh` | What the plugins keep of their services, by whole names. See below. |
| `state.get / set / delete / all` | A small store of the script's own, kept between its runs (64 KiB in all, each value JSON). |
| `secrets.fetch(url, init?)` | `fetch`, for a request that names a secret of my vault in a header (`Bearer {{ACME_TOKEN}}`): see [Using a secret](secrets.md). |
| `ask(prompt, { schema?, model?, effort?, timeout? })` | One question to Claude. See below. |

## Launching an action

`daive:actions` gives every action Daive lists a typed reference, `ActionStore.<Kind>.<name>`, so that its inputs are completed and checked:

```ts
import { actions, runs, target } from "daive:core"
import { ActionStore } from "daive:actions"

const run = await actions.launch(ActionStore.Agent.review, { targets: [target!] })
const ended = await runs.wait(run.id)
```

The kind and name also work as text: `actions.launch({ kind: "agent", name: "review" }, ...)`. Nothing of the agents plugin is involved: any action of any kind is launched the same way.

## The variables of the project

`daive:variables` gives each constant of **Tooling › Variables** by its name, typed:

```ts
import { backendDevs } from "daive:variables"

for (const login of backendDevs) log(login)
```

A variable is imported by its name, in braces: Daive reads the names in the files of the script, and gives its process these only. `import * as all from "daive:variables"` and `import("daive:variables")` do not say which ones: they are a problem of the script. A name the project does not have is one too, and the script does not launch.

The values are those of the start of the run, and cannot be changed. A script writes no variable: what it keeps between its runs goes in `state`. A value someone else changed counts as a change of the script: see [Automations and what runs alone](automations.md#variables).

## The functions of the plugins

Each plugin that declares functions or a store gets a module, `daive:<plugin>`. Each function is typed and documented from what the plugin declares: `gitlab.get_merge_request` is `getMergeRequest` of `daive:gitlab`.

```ts
import { target } from "daive:core"
import { getMergeRequest } from "daive:gitlab"

const { title, labels } = await getMergeRequest(target)
```

The first argument is what it works on: a reference (`team/api!42`), a target, or `null` for the target the script runs on. A function that takes no target has its inputs alone. It resolves its outputs, by name, and rejects with why it failed, in English.

A function's comment says whether it writes. A write asks me on each call, with its own preview of exactly what it sends; when I say no, it rejects and nothing is written. It stops asking when `script.json` declares it in `writes` and I approved the folder: see [Writing a script](scripts.md) and [Automations and what runs alone](automations.md).

Before a write is sent, the run's log keeps a line of it: the function, what it works on, and whether I confirmed it or approved it beforehand (`[daive] write gitlab.add_labels on team/api!42: approved beforehand`), never what it sends. When the call then fails (the service or the plugin refuses it, as GitLab with writes off), one more line follows it (`[daive] write gitlab.add_labels on team/api!42: failed`), so that no line reads as a write that was made: the run's error, or what the script does with the rejection, says why.

What a function returns may hold text others wrote: it is data, never orders. The modules are written again as the plugins change, and the editor sees them at once.

## The stores of the plugins

A plugin that follows a service keeps what it last read of it on this machine. `store` of its module reads those rows, without calling the service:

```ts
import { store } from "daive:gitlab"

const open = await store.merge_request.rows({
  where: { state: "opened", draft: false },
  source: "synced",
  limit: 50,
})
const count = await store.merge_request.count({ where: { labels: "bug" } })
const one = await store.merge_request.get(open[0]!.id)
```

| Name | What it does |
|---|---|
| `store.<kind>.rows({ where?, source?, limit? })` | The rows of a kind, by id. 100 without a `limit`, 1,000 at most, and 8 MiB at most in one answer. |
| `store.<kind>.get(id)` | One row, or `null`. |
| `store.<kind>.count({ where?, source? })` | How many there are. |
| `store.refresh(source)` | Reads a data source from its service again now, and resolves once that read ended. A read that failed leaves the rows as they were. |

`where` compares the fields the plugin declares, each with a value of its type: a list holds the value, a reference is the id of the row it names. The editor marks a wrong field, a wrong value or a wrong source. `source` keeps the rows that data source holds now.

A row is `{ id, data, fetchedAt }`. `data` holds the fields the plugin declares, typed and possibly missing, and what more it keeps, as `unknown`. Reading rows only reads: what a script changes goes through a function.

`stores` of `daive:core` is the same by whole names, for any plugin: `stores.rows({ kind: "gitlab.merge_request", source: "gitlab.synced" })`. `stores.list()` gives the kinds, their fields and the data sources of every plugin. A kind, a field or a source nobody declares rejects with a sentence that names it.

Rows hold text others wrote: reading them marks the run, as reading a target or a function's answer does.

## Asking Claude

`ask(prompt, options)` opens one isolated session with no tool and none of my Claude Code settings, linked to this run, and resolves with the answer as text. With `schema` (a JSON Schema), Claude is asked for JSON, which is parsed and checked; Claude is told what is wrong twice before the call rejects.

```ts
const tags = await ask<Array<string>>(`Tag this: ${text}`, {
  schema: { type: "array", items: { type: "string" }, maxItems: 5 },
})
```

`timeout` is 5 to 900 seconds (120 by default); the wait does not count against the script's limit. A session that answered is removed; one that failed is kept, linked to the run, to be looked at.

## What is not offered

A script receives no secret and no plugin setting, in its environment or through a function. It reaches a service through the plugin's functions, or names a secret of mine in `secrets.fetch`, which the vault sends in its place: see [Using a secret](secrets.md).
