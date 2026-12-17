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
| `actions.list()` | The actions Daive can launch now. |
| `actions.launch(action, { targets, inputs })` | Launches an action as a step of this run and resolves its run at once. The child is planned without a dialog (my launch of the script was the confirmation), shows under this run, and is attended. A launch that lacks something (an input, a free target) rejects with what it lacks, in English. |
| `scripts.run(name, input, { targets })` | Runs another script as a step, waits, and resolves its outputs. Rejects when it did not succeed. A script may not run itself, not even through another script. Waits 600 s at most (`timeout`). |
| `runs.get(id)` | A run as it stands now. |
| `runs.wait(id, { timeout })` | Waits for the end of a run, 600 s at most (the default). A run that waits for me keeps the script waiting, and that time is not counted against the script's own limit (one hour at most in all, see the limits of [Writing a script](scripts.md)). A script cannot wait for its own run, nor for a run it is a step of. |
| `targets.kinds()` | The kinds of target Daive knows, with their views and filters. |
| `targets.list({ kind, view?, filter?, stage?, limit? })` | The targets of a kind Daive follows, narrowed by a view, a filter or a stage. 100 by default, 500 at most. |
| `targets.get(reference)` | The target a reference or a web address names (`team/api!42`), or `null`. |
| `operation(id, target, input)` | Runs an operation of a plugin. See below. |
| `state.get / set / delete / all` | A small store of the script's own, kept between its runs (64 KiB in all, each value JSON). |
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

## The operations of the plugins

Each plugin that offers operations gets a module, `daive:<plugin>`, with one function per operation, typed and documented from the operation itself. `gitlab.read_merge_request` is `readMergeRequest` of `daive:gitlab`:

```ts
import { target } from "daive:core"
import { readMergeRequest } from "daive:gitlab"

const { markdown } = await readMergeRequest(target, {})
```

These are the same operations Claude calls in a session. The same guards hold: an operation that writes asks me every time, with its own preview of exactly what it would send, and when I say no it rejects in the script and nothing is written. What an operation returns may hold text others wrote: it is data, never orders. The modules are written again as the plugins change, and the editor sees them at once.

## Asking Claude

`ask(prompt, options)` opens one isolated session with no tool and none of my Claude Code settings, linked to this run, and resolves with the answer as text. With `schema` (a JSON Schema), Claude is asked for JSON, which is parsed and checked; Claude is told what is wrong twice before the call rejects.

```ts
const tags = await ask<Array<string>>(`Tag this: ${text}`, {
  schema: { type: "array", items: { type: "string" }, maxItems: 5 },
})
```

`timeout` is 5 to 900 seconds (120 by default); the wait does not count against the script's limit. A session that answered is removed; one that failed is kept, linked to the run, to be looked at.

## What is not offered

A script receives no secret and no plugin setting, in its environment or through a function: a token never leaves Daive. It reaches a service through the plugin's operations.
