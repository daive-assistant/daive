# Writing a script

## The list

The **Scripts** page lists the scripts of the project, with a search and two filters: **All** and **Problems**. A row shows the script's title and description, its inputs and outputs, and the kinds of target it launches from. From a row I can launch it, edit it, duplicate it or delete it (deleting removes its folder; its past runs stay in the history).

A folder is a script whatever is in it. A `script.json` that cannot be read, or a missing `script.ts`, shows as the script's **problems** rather than hiding it. A script with problems does not launch, and the editor does not save one whose fields are wrong.

**New script** opens the editor on a starter: **Blank** (reads the branch it runs on and returns it) or **Launch an action** (launches an action on its target, waits for its run and tells me how it ended).

## A name

A script's name is its folder's name: lower case letters, digits and dashes, starting with a letter or a digit, 64 characters at most. `.types` is therefore never read as a script. Renaming in the editor renames the folder, not what calls it (an automation that names the script keeps the old name).

## script.json

```json
{
  "version": 1,
  "title": "Review and tell",
  "description": "Launches the review agent on a merge request and tells me how it ended.",
  "inputs": [],
  "outputs": [{ "name": "status", "type": "string", "description": "How the review ended" }],
  "bindings": [{ "kind": "gitlab.merge_request" }],
  "effects": "external",
  "timeout": 1800
}
```

| Field | What it holds |
|---|---|
| `version` | `1`. |
| `title` | Optional: what menus show. The name without it. |
| `description` | One sentence: what it does. Required. |
| `button` | Optional: a shorter label, an icon and a color for its next-step button. |
| `inputs` | What a launch asks for. Each reaches the script by name, in the first argument of its default export. |
| `outputs` | What the script returns, read as these. They become the run's outputs. |
| `bindings` | The kinds of target it plugs onto, with the value each target gives its inputs. None: it launches on a workspace. |
| `placement` | Where it runs: the main folder (the default), an isolated copy, or the target's branch. |
| `writes` | Optional: the functions that write it may call without asking me, once I approved its folder (`["gitlab.add_labels"]`). Every other write asks. See below. |
| `effects` | `read` (it changes nothing), `local` (it changes files here) or `external` (it reaches other services). Told to me before a launch. |
| `timeout` | Seconds, 1 to 3,600; 120 without one. |
| `isolated` | `true` gives it a `HOME` of its own and no SSH agent. It is not a sandbox: see [What a script may and may not do](limits.md). |

Keys Daive does not know are kept when the editor saves.

### writes

A function that writes asks me before each call, with exactly what it sends. A script that labels every merge request of the week would ask me fifty times, so `script.json` may name the functions that stop asking:

```json
{ "writes": ["gitlab.add_labels", "gitlab.remove_labels"] }
```

Each is a function's name as the catalog has it: the plugin, a dot, the name. The comment of the function in the editor gives it. They leave without asking only when I approved the folder that declares them, and the list is part of that folder: adding a name is a change I approve like a change of the code. See [Automations and what runs alone](automations.md).

A name that is no function of this Daive, or a function that only reads, is a problem of the script: it saves, since another project may have that plugin, and does not launch here.

## script.ts

The default export is called once, with the inputs and the functions of Daive:

```ts
import { actions, notify, runs, target } from "daive:core"

export default async function () {
  const run = await actions.launch({ kind: "agent", name: "review" }, { targets: [target!] })
  const ended = await runs.wait(run.id)
  await notify({ title: `Review ${ended.status}`, href: ended.href })
  return { status: ended.status }
}
```

What it returns ends its run: each declared output is read from the returned object. An output of type target may be returned as text (`team/api!42`): Daive resolves it. What the script prints goes to the run's log. An error it throws fails the run with its message.

It runs in Daive's own Node, on the file where it is: TypeScript without a build, with erasable syntax only. It imports the files of its own folder, Node's modules, Daive's `daive:` modules and the packages of the project's `node_modules`. A file outside its folder (`../shared.ts`) is refused: keep what a script runs in its folder, which its approval covers. Its folder holds no link and no `node_modules` of its own: either is an issue, and the script does not run. The project's packages are not covered by an approval. See [What a script may and may not do](limits.md).

## Where it runs

In the run's checkout: the workspace's folder, or the worktree its placement asks for. Commands run there. The script's own files are beside its module (`import.meta.dirname`).

## How a run ends

| Outcome | Why |
|---|---|
| Succeeded | It returned, and what it returned reads as its outputs. |
| Failed | It threw, exited with a code, was stopped by a signal, ran past its time limit, returned more than 1 MiB, returned what is not JSON, or returned an output that does not read. The run says which, in a sentence. |
| Cancelled | I stopped it. Daive stops its process and everything it started. |
| Interrupted | Daive restarted while it ran. A script's run cannot be resumed: start it again. |

If the server itself crashed, the script's process may be left alive: Daive does not hunt for it after a restart.

## Limits

| What | Limit |
|---|---|
| Time | 120 s by default, 3,600 s at most (`timeout`). The time a call waits on Daive (a confirmation, a child run, a question to Claude) does not count, for 24 hours at most in all: by the clock, a run never lasts more than its `timeout` plus 24 hours. A confirmation I answer the next morning still finds the run. |
| One wait for a run | 600 s at most (`runs.wait`, `scripts.run`): a longer wait waits again. Never on its own run, nor on a run it is a step of. |
| Log | 1 MiB. |
| What it returns | 1 MiB. |
| One call to Daive | 1 MiB for what it sends. |
| Rows of a store in one answer | 1,000 rows and 8 MiB. Past 8 MiB the call rejects: a smaller `limit` or a narrower `where` fits. |
| Calls to Daive at once | 8, 2 of them questions to Claude. A call past them is refused. |
| Its state | 64 KiB. |
| Scripts launching scripts | 5 deep at most. A script may not launch itself, not even through another script. |
