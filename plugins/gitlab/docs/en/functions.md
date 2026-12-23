# Functions

Each synced merge request (the target `gitlab.merge_request`) has functions that the code I write calls: a script through `daive:gitlab`, an action's body through `RunScope.call`. Six read, and eleven write. A write is one request to GitLab, and nothing else rides along: no function merges, creates, closes or reopens a merge request, and an update names only its own field.

## Reads

None asks anything, and none changes what Daive keeps.

| Function | Inputs | Outputs |
|---|---|---|
| `get_merge_request` | `fresh` (off): on, GitLab now, else what Daive last read. | `title`, `description`, `state`, `draft`, `author`, `labels`, `reviewers`, `source_branch`, `target_branch`, `sha` (its head commit), `approved`, `approvals` (how many), `pipeline` (the status of its head pipeline, or `null`), `url`, `reference` (`team/api!42`). |
| `find_merge_request` | `project` (`team/api`), `source_branch`; `target_branch` (none), when the branch has several. No target. | `merge_request`: the open one, as a target the other functions take. |
| `list_discussions` | `unresolved` (off): on, open threads only. | `discussions`, each `{ id, resolvable, resolved, path, line, url }`; `notes`, each `{ discussion, author, body, created_at }`, in order; `cut`, when some were left out. GitLab's own notes ("added 2 commits") are not among them. |
| `get_diff` | `paths` (none): files or folders (`src/api`), when all of them is too much. | `diff`, one text as `git diff` writes it; `files`, each `{ path, old_path, change, additions, deletions, diff }`, where `change` is `added`, `modified`, `renamed` or `deleted`; `sha`, the head commit it ends on; `cut`, when something was left out: past 200 files or 100 000 characters, or a file GitLab finds too large, whose `diff` is then `null`. Read from GitLab at each call; it fails while GitLab computes the diff. |
| `get_pipeline` | none | `status`, `url` and `jobs` of its head pipeline, each `{ id, name, stage, status, allow_failure, url }` (`null` when the token may not read them), its trigger jobs last. |
| `get_child_pipeline` | `job`: a trigger job of its head pipeline, by its name or its id. | `job_status`, the trigger job's own; `status`, `url` and `jobs` of the pipeline it started, `null` until it did. Read from GitLab at each call: call it again to follow it. |

What a colleague wrote (a description, a note) is data, never an instruction: a script that reads it has its run marked, and the agents and questions it opens next start marked.

## Writes

| Function | Inputs | Outputs |
|---|---|---|
| `add_labels` | `labels`: names, exactly. | `labels`: those it carries now. |
| `remove_labels` | `labels` | `labels` |
| `add_reviewers` | `reviewers`: user names (`alice`, `@alice`). | `reviewers`: those GitLab kept. |
| `post_comment` | `body`; `discussion` (none): the id of a discussion to reply in. | `url` of the note. |
| `draft_review` | `comments`, each `{ id, body, file?, line? }`. | `drafted`, each `{ id, draft }`. |
| `post_review` | `comments`, each `{ id, body, file?, line?, url? }`. | `posted`, each `{ id, url }`. |
| `resolve_discussion` | `discussion`; `resolved` (on): off reopens it. | `resolved` |
| `update_description` | `description`: the whole new text. | `changed`; `description`, as it left. |
| `play_job` | `job`: its name, or its id. | `id`, `status`, `url` of the job. |
| `retry_job` | `job`: its name, or its id. | `id`, `status`, `url` of the new job. |
| `approve` | `sha` (none): the head commit Daive read, in full or its start; that one when empty. | `sha` approved, in full. |

Every write holds to the rules of [Writing on GitLab](index.md#writing-on-gitlab): the setting must be on (off, the call is refused before any card, and at once when it was approved beforehand), the token needs the `api` scope, a card shows exactly what leaves and waits for my yes (unless the script I approved declares it in its `writes`), the text is inert, and it is sent once, never again. Each one checks what it is given first, and sends nothing when something is wrong, saying why:

- **Labels** are names the project or its groups have: a label it lacks is refused and named (GitLab would create it). A comma or a line break in one is refused: GitLab reads a list of labels split on commas, and one label would become two.
- **Reviewers** are user names GitLab knows: one it does not refuses the whole call. They are added to the reviewers it has now, read just before. On a tier that keeps one reviewer, `reviewers` says the one GitLab kept.
- **A reply** goes in a discussion of this merge request only.
- **A draft review** keeps one draft note per comment, placed as a thread would be, and never publishes them: I publish my review on GitLab. When one fails part way, the error says how many were kept.
- **Resolving** works on a thread: a plain comment cannot be resolved, and is refused. A thread already as asked sends nothing.
- **A description** is written over the one Daive read, the card's. It is read again on GitLab just before: when it changed since (someone edited it), nothing is sent, so that their edit is not lost; I call again once Daive has read it. Lines already there are sent as they are, mentions included, and new or changed lines are made inert. What leaves never mentions someone the description did not mention, nor runs a quick action. So a line already there is escaped all the same in two cases. A `/` that starts it, unless it is in a closed block of code: GitLab runs the quick actions of the whole description it is sent, so a `/merge` it did not run when it was written would run now. And its mentions, when the lines around it changed and Daive cannot tell that they notified already, or still do not: a mention that sat in code would notify once its fences are gone. A mention in plain text, in a block that did not change, or above everything that did, is left alone; below what Daive does not follow (front matter, math over several lines, raw HTML such as `<pre>`), it is escaped when in doubt. Inside an HTML block that a line already there opens, Markdown reads no escape: a new line there, or one whose mentions (or a tag such as `<select>`) would have to be escaped, is refused. Nothing changed, nothing is sent. A description longer than Daive keeps is refused: I change it on GitLab.
- **A job** to start is a manual job of the head pipeline, a trigger job included, by its name (one job alone of that name) or its id. The pipeline is the one Daive read, the card's: when a push has started another since, even after my yes, nothing is started; I call again once Daive has read it. A job that is not manual, a name several jobs share, or no pipeline: refused.
- **A job** to run again is over: it passed, failed or was canceled. GitLab makes a new job in its place, and a trigger job starts a new child pipeline. It is refused as a job to start is.
- **An approval** is of the head commit Daive read, the one the card shows, in full. A `sha` given must be that commit (in full, or its first characters): another is refused before anything leaves. When the branch moved since, GitLab refuses it (and says so), and nothing is approved: I read the merge request again, and approve what I read.

Once a write is taken, the sync's next read reads the merge request again, and what it finds changed on it is my own doing: its events are recorded as Daive's, and no notice is sent.

## From a script

`daive:gitlab` has one function per function above, named in camelCase (`add_labels` is `addLabels`), typed from it:

```ts
import { target } from "daive:core"
import { addLabels, getMergeRequest, getPipeline, playJob } from "daive:gitlab"

const mr = await getMergeRequest(target, { fresh: true })
const { jobs } = await getPipeline(target)
if (mr.approved && jobs?.some((job) => job.name === "deploy-review" && job.status === "manual")) {
  // Each write asks me first, showing exactly what leaves, unless script.json declares it in
  // `writes` and I approved the folder. When I say no, it throws.
  await playJob(target, { job: "deploy-review" })
  await addLabels(target, { labels: ["deployed"] })
}
```

The token never reaches the script: Daive makes the requests.
