# Writing a script

## The list

The **Scripts** page lists the scripts of the project, with a search and filters, each with its count: **All**, one per kind of target the scripts launch from, and **Problems** while a script has some. A row shows the script's title and description, its inputs and outputs, and the kinds of target it launches from. From a row I can launch it, edit it, duplicate it or delete it (deleting removes its folder; its past runs stay in the history).

A folder is a script whatever is in it. A `script.json` that cannot be read, or a missing `script.ts`, shows as the script's **problems** rather than hiding it. A script with problems does not launch, and the editor does not save one whose fields are wrong.

**New script** opens a new script in the editor, on a starter: **Blank** (reads the branch it runs on and returns it) or **Launch an action** (launches an action on its target, waits for its run and tells me how it ended). My first change makes it a draft, which is not in the project until I create it: see [Create with Claude](with-claude.md#drafts).

## A name

A script's name is its folder's name: lower case letters, digits and dashes, starting with a letter or a digit, 64 characters at most. `.types` is therefore never read as a script. Renaming in the editor renames the folder, not what calls it (an automation that names the script keeps the old name).

## script.json

This one labels a merge request for review and says in a comment which others of its project wait for one, among those Daive keeps of GitLab (mine and those I review, unless its sync queries say more); the reviewer it asks for is optional:

```json
{
  "version": 1,
  "title": "Ready for review",
  "description": "Labels a merge request for review and says in a comment which others of its project, among those Daive keeps, wait for one.",
  "inputs": [
    {
      "name": "reviewer",
      "type": "string",
      "label": { "literal": "Reviewer" },
      "help": { "literal": "A user name to add as its reviewer. Asks me first." },
      "required": false
    }
  ],
  "outputs": [
    {
      "name": "waiting",
      "type": "number",
      "label": { "literal": "Others waiting" },
      "description": "How many other merge requests of its project, among those Daive keeps, wait for a review."
    }
  ],
  "bindings": [{ "kind": "gitlab.merge_request" }],
  "effects": "external",
  "writes": ["gitlab.add_labels", "gitlab.post_comment"]
}
```

| Field | What it holds |
|---|---|
| `version` | `1`. |
| `title` | Optional: what menus show. The name without it. |
| `description` | One sentence: what it does. Required. |
| `button` | Optional: a shorter label, an icon and a color for its next-step button. The icon and the color are also the script's own in the list, the menus and its runs. |
| `inputs` | What a launch asks for: each a `name`, a [`type`](#types), a `label` (`{ "literal": "…" }`), and optionally `help`, `required` (`true` without it) and `default`. Each reaches the script by name, in the first argument of its default export. |
| `outputs` | What the script returns, read as these: each a `name`, a [`type`](#types), a `label` and a `description`, required unless `"required": false`. They become the run's outputs. |
| `bindings` | The kinds of target it plugs onto, with the value each target gives its inputs. None: it launches on a workspace, or on nothing when it needs none (`placement`). |
| `workspaces` | Optional: the only workspaces it is offered and launched in, each by its repository or its name: `[{ "repo": "gitlab.example.com/team/api", "name": "api" }]`. All of them without it. |
| `inMenus` | Optional: `false` keeps it out of the **Actions** menu and the button of its targets, for a script that only other actions use. Sessions, scripts, workflows, automations and its own page still launch it. `true` without it. |
| `placement` | Where it runs: the main folder (the default), an isolated copy, the target's branch, or `{ "_tag": "NoWorkspace" }` for a script that needs no workspace. See [Where it runs](#where-it-runs). |
| `example` | Optional: a value for each input, by name (`{ "since": "7 days" }`), what **Test** starts with. Nothing else reads it. It goes in git: no secret in it. See [Try it before saving](test.md). |
| `writes` | Optional: the functions that write it may call without asking me, once I approved its folder (`["gitlab.add_labels"]`). Every other write asks. See below. |
| `secrets` | Optional: the names of the secrets of my vault its requests use (`["ACME_TOKEN"]`), never a value. See [Using a secret](secrets.md). |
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

A name that is no function of this Daive, or a function that only reads, is a problem of the script: it saves, since another project may have that plugin, but the save approves nothing, and it does not launch here.

A request made with a secret is named by its method and address, `POST https://api.acme.com/deploys`: see [Using a secret](secrets.md).

## Types {#types}

A type is a short word, or a [JSON Schema](https://json-schema.org):

| Type | Its value | JSON Schema |
|---|---|---|
| `"string"` | One line of text. | `{ "type": "string" }` |
| `"text"`, `"markdown"` | Several lines; the second is shown laid out. | `"format": "multiline"`, `"markdown"` |
| `"url"`, `"branch"`, `"path"` | An http(s) address, a git branch, a file's path. | `"format": "uri"`, `"branch"`, `"path"` |
| `"number"` | A number. | `{ "type": "number" }` |
| | A whole number. | `{ "type": "integer" }` |
| `"boolean"` | Yes or no. | `{ "type": "boolean" }` |
| `"date"` | A day, with its time or not. | `"format": "date"` |
| | A day and its time. | `"format": "date-time"` |
| `{ "choice": ["small", "large"] }` | One of these texts. | `{ "enum": ["small", "large"] }` |
| `{ "target": "gitlab.merge_request" }` | A target of this kind, `"*"` for any, or an item of the schema of this name (`schemas.contact`). | `{ "type": "object", "x-daive-target": "gitlab.merge_request" }` |
| `{ "list": "string" }` | A list. | `{ "type": "array", "items": { … } }` |
| `{ "record": { "file": "path" }, "required": ["file"] }` | An object of named fields. | `{ "type": "object", "properties": { … }, "required": ["file"] }` |

Lists and objects hold each other, 8 levels at most, with 200 fields at most in each input or output. The short words say one level; anything deeper is a JSON Schema, wherever a type goes:

```json
{
  "name": "findings",
  "label": { "literal": "Findings" },
  "description": "What the review found.",
  "type": {
    "type": "array",
    "items": {
      "type": "object",
      "properties": {
        "file": { "type": "string", "format": "path", "description": "Where it is" },
        "lines": { "type": "array", "items": { "type": "integer" } }
      },
      "required": ["file"]
    }
  }
}
```

Of JSON Schema, Daive reads `type`, `enum` of texts, the `format`s above, `items`, `properties`, `required`, `title`, `description` and `x-daive-target`. Any other word (`$ref`, `anyOf`, `pattern`, `minimum`, `"additionalProperties": false`) is a problem said at its place, never ignored in silence.

A value is checked against its type wherever it enters: at launch, in what the script returns, in what Claude gives a tool. A problem names its place, such as `findings.1.file`. A file written with the short words keeps them: Daive writes a JSON Schema only for what they cannot say.

In the editor, **Inputs and outputs** has two ways to write the same thing. **Fields** adds, names and types each value, the fields of an object and the items of a list under it. **JSON Schema** is the whole of it as text: **Beautify** lays it out, and what does not read is listed with its line. What I write there is taken when I leave the text; while it does not read, it is kept as I wrote it, and the script cannot be saved. When the draft changed meanwhile, I choose between its version and mine; before a name goes with what fills it from a target, the editor says so.

## script.ts

The default export is called once, with the inputs and the functions of Daive. The program of « Ready for review »:

```ts
import { log, target } from "daive:core"
import { addLabels, addReviewers, postComment, store } from "daive:gitlab"

/** The label that puts a merge request in review. */
const REVIEW = "RFR"

export default async function (input: { reviewer?: string }) {
  if (target === null) throw new Error("Launch me on a merge request.")
  // What Daive keeps of GitLab: no request leaves for it.
  const mine = await store.merge_request.get(target.id)
  if (mine === null || mine.data.project == null) {
    throw new Error("Daive keeps nothing of " + target.label + " yet.")
  }
  const waiting = await store.merge_request.rows({
    where: { project: mine.data.project, state: "opened", labels: REVIEW, draft: false },
  })
  const others = waiting.filter((one) => one.id !== mine.id).map((one) => one.data.reference)
  // Not in my script.json's writes: it asks me first, and my no stops here.
  if (input.reviewer) await addReviewers(target, { reviewers: [input.reviewer] })
  await addLabels(target, { labels: [REVIEW] })
  await postComment(target, {
    body:
      others.length === 0
        ? "Ready for review."
        : "Ready for review. Also waiting on this project, among those I follow: " + others.join(", ") + ".",
  })
  log(target.label + " is in review, beside " + others.length + " others")
  return { waiting: others.length }
}
```

Once I saved it (or launched it myself and said yes to its card), its folder is approved, with its two writes. Launched on `team/api!42`, by me, by an automation or by a plugin, it reads the store, adds the label and posts the comment without a card; its log says so of each:

```text
[daive] write gitlab.add_labels on team/api!42: approved beforehand
[daive] write gitlab.post_comment on team/api!42: approved beforehand
```

Given a reviewer, `addReviewers` asks me first with what it sends: it is not in `writes`. My no rejects the call, the script throws, and nothing of it leaves, the label and the comment included. With GitLab's writes off in its settings, every write is refused, the declared ones too. Once someone changes the folder (a `git pull`, an edit), an automation or a plugin that starts it waits for my yes first; see [Automations and what runs alone](automations.md).

What it returns ends its run: each declared output is read from the returned object. A target may be returned as text (`team/api!42`), itself or inside an object or a list: Daive resolves it, and the run fails when it names none. What the script prints goes to the run's log. An error it throws fails the run with its message.

It runs in Daive's own Node, on the file where it is: TypeScript without a build, with erasable syntax only. It imports the files of its own folder, Node's modules, Daive's `daive:` modules and the packages of the project's `node_modules`. A file outside its folder (`../shared.ts`) is refused: keep what a script runs in its folder, which its approval covers. Its folder holds no link and no `node_modules` of its own: either is an issue, and the script does not run. The project's packages are not covered by an approval. See [What a script may and may not do](limits.md).

## Where it runs

In the run's checkout: the workspace's folder, or the worktree its placement asks for. Commands run there. The script's own files are beside its module (`import.meta.dirname`).

A script that only calls functions, reads stores, asks Claude or computes needs no repository. **It needs no workspace**, in the **Launch** tab of its editor, says so (`"placement": { "_tag": "NoWorkspace" }`):

- nothing asks for a workspace when it starts: not the launch dialog, a schedule, an automation, a workflow, a tool of Claude nor another script. One that launches from a kind of target still asks for that target, and works on it without its folder;
- it runs in an empty folder of its own, which goes with its run. `cwd` and `DAIVE_CHECKOUT_DIR` are that folder, and `DAIVE_WORKSPACE_DIR` is absent. The sessions it opens with `ask` are there too;
- a run it launches gets no workspace from it. One that needs a workspace is refused, and the call says why.

A script cannot need no workspace and use one: with `workspaces`, a binding of kind `workspace`, a binding on the target's branch, or an input filled from the workspace, it has a problem, shown where it is, and does not launch.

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
