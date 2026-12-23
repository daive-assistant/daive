# Operations and functions

The issue target (`linear.issue`) offers five operations to Claude in a session, and four of them as functions to the code I write: a script through `daive:linear`, an action's body through `RunScope.call`. A write is one mutation of a closed list sent to Linear, and nothing else rides along: none deletes, archives or moves an issue to another team.

| Name | Effect | For | Inputs | Outputs |
|---|---|---|---|---|
| `read_issue` | read | Claude | none | `issue`: the issue as Markdown, its properties, description, blockers, sub-issues and last 20 comments. |
| `search_issues` | read | Claude, scripts | `filter` (empty: every issue), `limit` (20; 50 at most). Takes no issue. | `issues`, each `{ key, title, team, state, state_type, priority, assignee, labels, parent, url, updated_at }`, newest change first; `total`, how many match in all. |
| `post_comment` | write | Claude, scripts | `body`: Markdown. | none |
| `update_issue` | write | Claude, scripts | Each optional, at least one: `title`, `state`, `assignee`, `priority`, `estimate`, `add_labels`, `remove_labels`, `description`. | none |
| `create_issue` | write | Claude, scripts | `team` (its key), `title`, `description` (optional), `parent` (optional: a key, the new issue is its sub-issue). Takes no issue. | `issue`: the issue created, which the run lists among what it produced. |

`read_issue` is for a model alone: a script reads the issue itself in the store (below). Its comments are read from Linear when it is called; everything else comes from Daive's copy. When Linear cannot be reached, the Markdown says the comments were not read.

`search_issues` answers from the copy, and asks Linear nothing. Its filter is the one of the list (see [Views and the filter](index.md#views-and-the-filter)): words found in the title or the key, or conditions such as `team:ENG AND state_type:started AND assignee:me`.

## The values of a write

`update_issue` names everything by its name in the issue's team, case aside: a state (`In Review`), a member (their handle or their name, `me`, or `nobody` to unassign), a priority (`urgent`, `high`, `medium`, `low`, `none`), labels. A `title` replaces the whole title, and an `estimate` is a whole number of points, on the scale of the team; it cannot be removed from here. A value Linear does not know is refused, with the list of the possible ones, in English, so that Claude can correct itself. The card shows each change from what it is to what it becomes: `State: Todo → In Review`, `Labels: + api, − ui`.

A change is written over the issue as Daive read it, the card's. Just before it leaves, Daive reads the issue again: when Linear says otherwise for a field it changes (someone moved it, or edited the title or the description), nothing is sent, and the call is refused. A new `description` replaces the whole text: lines already there leave as they are when nothing in them can wake someone up, and new or changed lines are made inert.

## What every write holds

Every write holds to the rules of [Changing issues](index.md#changing-issues):

- The setting `allowWrites` must be on. Off, the call is refused before any card, and also when it was approved beforehand.
- A card shows exactly what leaves (a comment's text as it will be posted, the changes, the new issue) and waits for my yes, at every call, whatever the session's mode. A function's write stops asking only when the action I approved declares it: a script whose `script.json` names `linear.post_comment` in its `writes`, in a folder I approved. Its run's log then keeps `[daive] write linear.post_comment on ENG-7: approved beforehand`.
- Claude's text is made inert: no `@mention`, no address of someone's profile left a link. Nobody is notified by what Claude writes.
- It is sent once, never again. When Linear does not answer, nothing is sent twice: the call says so, and the issue has to be checked. Every refusal tells the model `Do not retry`.
- In a session nobody launched, a write is refused before any card.

## From a script

`daive:linear` has one function per function above, named in camelCase (`post_comment` is `postComment`), typed from it:

```ts
import { target } from "daive:core"
import { postComment, searchIssues, updateIssue } from "daive:linear"

const { issues } = await searchIssues({ filter: "team:ENG AND blocked AND assignee:me", limit: 10 })
for (const issue of issues) {
  // Each write asks me first, showing exactly what leaves, unless script.json declares it in
  // `writes` and I approved the folder. When I say no, it throws.
  await postComment(issue.key, { body: "Still blocked: I will look at it tomorrow." })
}
await updateIssue(target, { state: "In Review" })
```

## The store

`store` of `daive:linear` reads what Daive keeps of Linear, without asking Linear anything:

```ts
import { store } from "daive:linear"

const mine = await store.issue.rows({ where: { mine: true, open: true }, source: "synced" })
const sub = await store.issue.rows({ where: { parent: mine[0]!.id } })
```

It holds each kind the plugin declares. `issue` is the whole issue in `data.issue` (its description included), and is narrowed by `key`, `team`, `parent` (its parent's id), `open`, `mine` and `updatedAt`. `team`, `label`, `project`, `user` and `view` are what Linear says of them. `cursor` is where the copy stands: the ids of the organization and of me, and Linear's page cursor, nothing secret. Each read marks the run as having read text others wrote.

`store.refresh("linear.synced")` reads Linear again now, as the list's refresh does, as often as the script calls it: a script that loops on it spends the key's hour of Linear (see [Linear's limits](index.md#linears-limits)).

The API key never reaches the script: Daive makes the requests.
