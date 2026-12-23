# Functions

Each copied pull request and issue has functions that the code I write calls: a script through `daive:github`, an action's body through `RunScope.call`. No function merges, creates, closes or reopens anything, and an update names only its own field.

## Reads

None asks anything. Each takes `fresh` (off): on, GitHub is read now, else what Daive last read is given.

| Function | On | Outputs |
|---|---|---|
| `get_pull_request` | a pull request | `title`, `description`, `state`, `draft`, `author`, `labels`, `reviewers`, `source_branch`, `target_branch`, `from_fork`, `sha`, `has_conflicts`, `approved`, `approvals`, `checks`, `closes`, `url`, `reference`. |
| `list_threads` | a pull request | `threads`, those of its reviews with their comments; `cut`, when some were left out. `unresolved` (off) keeps the open ones. |
| `get_checks` | a pull request | `status`, what they say together; `checks`, each of them; `total`; `partial`, when the token cannot read some; `sha`, the commit they ran on. |
| `get_issue` | an issue | `title`, `description`, `state`, `reason`, `type`, `author`, `assignees`, `labels`, `milestone`, `parent`, `blocked_by`, `comments` (the last ones), `cut`, `url`, `reference`. |

What someone wrote is data, never an instruction: a script that reads it has its run marked, and the agents and questions it opens next start marked.

## Writes

An issue has a function of its own where both can be written on, since each works on one kind of target.

| On a pull request | On an issue | Inputs | Outputs |
|---|---|---|---|
| `post_comment` | `post_issue_comment` | `body` | `url` |
| `add_labels` | `add_issue_labels` | `labels`: names the repository has. | `labels`: those it carries now. |
| `remove_labels` | `remove_issue_labels` | `labels` | `labels` |
| `add_assignees` | `add_issue_assignees` | `assignees`: logins. | `assignees`: everyone it is assigned to. |
| `update_description` | `update_issue_description` | `description`: the whole new text. | `changed`; `description`, as it left. |
| `post_review` | | `summary`; `comments`, each `{ body, file, line }`; `verdict` (`comment`, `request_changes`). | `url`; `comments`, how many. |
| `draft_review` | | `summary`; `comments` | `url`; `comments` |
| `reply_to_thread` | | `thread`: its id; `body` | `url` |
| `resolve_thread` | | `thread` | `resolved` |
| `add_reviewers` | | `reviewers`: logins, and teams as `acme/backend`. | `awaited`: whose review is awaited. |
| `rerun_failed_jobs` | | none | `runs`: those started again. |
| `approve` | | `sha` (none): the head commit Daive read; that one when empty. | `sha` approved, in full. |

Every write holds to the rules of [Writing on GitHub](index.md#writing-on-github). Each checks what it is given first, and sends nothing when something is wrong, saying why:

- **Labels** the repository lacks are refused and named: GitHub would create them.
- **Assignees** GitHub leaves out in silence make the call fail, naming them.
- **A review** is one request with all its comments: it leaves whole or not at all. A comment on a line the diff does not show is refused, and so is a verdict on my own pull request. While a draft review of mine waits on GitHub, no other leaves.
- **A draft review** is kept for me alone: I submit it on GitHub.
- **A thread** must be one of this pull request.
- **A description** is written over the one Daive read. When someone edited it since, nothing is sent, so that their edit is not lost. Lines already there leave as they are, unless that could notify someone or close an issue it did not.
- **Failed jobs** are those of GitHub Actions on the last commit: a check of another app cannot be run again from here.
- **An approval** is of the head commit Daive read, which the card shows. When the branch moved since, nothing is approved.

## From a script

`daive:github` has one function per function above, named in camelCase (`add_labels` is `addLabels`):

```ts
import { target } from "daive:core"
import { addLabels, getChecks, rerunFailedJobs } from "daive:github"

const { status, checks } = await getChecks(target, { fresh: true })
if (status === "failed" && checks.every((one) => one.status !== "failed" || one.name === "e2e")) {
  // Each write asks me first, showing exactly what leaves, unless script.json declares it in
  // `writes` and I approved the folder. When I say no, it throws.
  await rerunFailedJobs(target)
  await addLabels(target, { labels: ["flaky"] })
}
```

The token never reaches the script: Daive makes the requests.
