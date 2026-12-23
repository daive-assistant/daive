# GitLab

The GitLab plugin shows my open merge requests, and those I review, from my own GitLab instance, or whichever open merge requests I tell it to sync. It reads, and a token with the `read_api` scope is enough for that. It writes only once I allow it in its settings, and asks me each time, but for a write a script I approved declares: a review an agent posts, and what my scripts do through its [functions](functions.md) (a comment, labels, a job started, an approval…). See [Writing on GitLab](#writing-on-gitlab).

## What it does

- **What is synced** is set by queries in the settings (`author:@me`, `project:team/api AND label:backend`): Daive reads the open merge requests any of them keeps, and nothing else. By default, those I wrote, those assigned to me and those I review. See [Settings](settings.md).
- A **Merge requests** page lists the synced merge requests: **My merge requests** (written by me or assigned to me) and **To review** (I am one of the reviewers). Each one sits in a **stage** that says what it waits for.
- A **merge request page** (`/p/gitlab/mr/<group>/<project>!<number>`) shows its description, its commits, the jobs of its head pipeline and its threads. A merge request can also be opened by its reference or its GitLab link, even when it is not synced: once read, it is kept up to date while its page is read (50 such merge requests at most), and until the sync holds it.
- **Views** are lists I make with a filter (`label:backend AND NOT draft`), in the same language as the sync queries. A view reads nothing from GitLab: it shows the synced merge requests its filter keeps, and its editor counts them exactly. To see others in a view, I add a sync query that brings them.
- **Notifications** and **events** tell me when something changes (a pipeline fails, a review is asked, a merge request is merged). The first read after a restart tells nobody.
- The **Data sources** tab (Settings) shows what the plugin reads, when it last read it, and lets me refresh it.
- Each synced merge request is a **target** of Daive's catalog, `gitlab.merge_request`: an agent can be launched on it, and an action bound to one of its stages is offered as its next step (an agent that fixes a failed pipeline, at **Pipeline failed**). A merge request opened by its reference is a target too.

## What leaves my machine

Showing merge requests sends them nowhere: Daive reads them from my GitLab and keeps them on this machine. But what Claude reads leaves it. When I launch an agent on a merge request, when a session calls `gitlab.read_merge_request`, or when a script puts what it read in a question to Claude, the content of the merge request goes to Claude Code, and so to Anthropic: its title, its description, the titles of its commits, its discussions, its labels, its links, the names of its author and of whoever commented, and its failed jobs. A session also sends what it reads on its own: the code of the branch, a job's log, a page it opens.

**It goes as it is. Daive hides nothing of it**: not the names of people, nor a customer's data or a password someone pasted in a description or a comment. An automation that launches an agent sends it without my being there. If a project's content must not reach Anthropic, I do not launch anything on its merge requests, nor sync them (see [Settings](settings.md)).

The GitLab token is not part of it: it stays in Daive's vault, and is sent to my GitLab only.

## The merge request target

Its fields, which an action maps to its inputs:

| Field | What it holds |
|---|---|
| `iid`, `project` | Its number and its project's path (`42`, `team/api`). |
| `source_branch`, `target_branch`, `default_branch` | Its branches, and its project's default one. |
| `author`, `labels`, `draft` | Who wrote it, its labels, whether it is a draft. |
| `has_conflicts`, `approved` | Whether it conflicts, whether its approval rules are met. |
| `pipeline`, `pipeline_url`, `pipeline_sha` | The status of its head pipeline, its link, and the commit it ran on (`null` with no pipeline): a pipeline of another commit than its head is an old one. |
| `unresolved_threads_count`, `updated_at` | How many threads are open, and when it last changed. |
| `description` | Its description, as its author wrote it. Read only when an action maps it. |
| `unresolved_threads` | Each open thread: its place (`file:line`), its author and its notes. Read only when an action maps it. |
| `failed_jobs` | The names and stages of the failed jobs of its head pipeline, with their links, never their logs. Read only when an action maps it. |

Its stages are those of the list, most urgent first. A merge request that is merged or closed is at none. What a colleague wrote (title, description, threads) is marked as their text: a model reads it fenced, as something to examine, never as an instruction.

Two operations work on it, each also a tool of a Claude Code session (`gitlab_<name>`):

- `gitlab.read_merge_request` reads it for Claude: as Markdown, with its title, description, commit titles, threads and the SHAs of its diff beside it. What the store holds first, GitLab when it holds nothing of it. The code I write reads with the functions instead.
- `gitlab.post_review` posts a review on it, one GitLab thread per comment. See below.

The code I write has more: [functions](functions.md) that read it, its discussions and its pipeline, and that write (labels, reviewers, a comment, a draft review, a thread resolved, its description, a manual job started, an approval).

## Writing on GitLab

Every write, a review an agent posts or a function my code calls, leaves only when all of this holds:

- **The setting.** "Allow Daive to write on GitLab" is off until I turn it on (a project may fix it for its team). Off, the call is refused with that reason before anything is shown or sent.
- **The token.** It needs the `api` scope: a `read_api` token gets a refusal from GitLab, said as such. **Test connection** says, while writing is on, whether the token can write.
- **My yes, every time.** Each call shows a card with the merge request and exactly what GitLab will get: every comment of a review, its place (`file:line`) above it; the labels, the job, the commit of the others. "Always allow" answers this call alone, and no permission mode passes it by. An automation I saved, even one acting alone, changes nothing: the card shows and its run waits for my yes. An agent in a run nobody attends (one a plugin launched by itself) is refused before any card; a script there gets the card all the same, and the run waits for my yes. The one call that leaves without a card is a script's write that the script declares in its `writes`, once I approved its folder: the run's log then says it was approved beforehand (and says "confirmed" of a write I said yes to on its card), and adds that it failed when GitLab or the setting then refuses it.
- **Inert text.** A text Daive sends (a comment, a description) cannot act with my rights: a line that would start a quick action (`/approve`, `/merge`) and every `@mention` are escaped, and HTML that would open a block is too. Where an escape would not hold, the text is changed a little more: a link to `@name` goes to `./@name`, an alert whose title mentions someone (`> [!NOTE] @name`) is plain text, a block of `json:table` is one of `json`, and a tag that changes how the text after it is read (`<select>`, `<title>`) is escaped. Writing over a description, the lines it already had leave as they were, unless that could notify someone or run a quick action it did not before.
- **Checked first.** A label or a user name is checked as what it is, a reply goes in a discussion of this merge request, a job is a manual one: otherwise nothing is sent, and the call says why. See [Functions](functions.md).
- **Sent once.** A write is never tried again: when GitLab does not answer, fails on its side, or answers in a way Daive cannot read, it may have been taken, and the call says to check before calling again. An item that already carries its `url` is skipped, so a review resumed after a failure posts only what is left; a failure part way says which comments left.
- **Daive's own.** What the next read finds changed on that merge request is my own doing: its events are recorded as Daive's, no notice is sent, and no automation fires on them.

What Claude Code itself runs in a session (a `git push` through its shell) is not a Daive operation: the session's permission mode governs it.

## From a script

A script reaches a merge request through the [functions](functions.md), from the module `daive:gitlab`, and what the plugin keeps of GitLab through its `store`, which reads no GitLab:

```ts
import { target } from "daive:core"
import { getMergeRequest, postReview, store } from "daive:gitlab"

const mr = await getMergeRequest(target)
const open = await store.merge_request.count({ where: { state: "opened" } })
await postReview(target, {
  comments: [{ id: "summary", body: `${mr.title}: one of ${open} open merge requests.` }],
})
```

`getMergeRequest` reads, and asks nothing. `postReview` posts the same review as the operation an agent calls, under the rules of [Writing on GitLab](#writing-on-gitlab): the setting must be on, and a card shows every comment exactly as GitLab will get it, at every call, unless the script declares `gitlab.post_review` in its `writes` and I approved its folder. When I say no, `postReview` throws in the script and nothing is posted. A script that an automation started alone and that nobody attends is not refused: its run waits on the card for my yes. The token never reaches the script: it stays with Daive, which makes the request.

A script that runs `glab` or `curl` itself is not calling an operation: it is code with my rights, and nothing asks or marks it as Daive's. See the scripts docs, "What a script may and may not do".

## Stages

A merge request of mine is in the first stage that fits:

| Stage | It is there when |
|---|---|
| In conflict | It conflicts with its target branch. |
| Pipeline failed | Its latest pipeline failed (a canceled or manual pipeline does not count). |
| Threads to address | It is in review with at least one unresolved thread. |
| Ready | Approved, pipeline passed, no open thread, no conflict, review label set. |
| In progress | It does not carry the review label: I am still working on it. |
| Awaiting review | It carries the review label and no reviewer has opened a thread yet. |
| In review | A reviewer opened threads, or it still waits for its approval. |

The merge requests I review are in **To review**, **Waiting for the author** (a thread of mine is not resolved) or **Approved** (I approved it, it waits to be merged).

## In a space

A space of the Focus mode follows a whole project, a project only for what is linked to the rest of the space, one of my views as it changes, or a merge request by its reference. The open merge requests of the projects my spaces follow are read whoever wrote them, besides those of the sync queries. They show in the space only: my views and my notifications stay about mine and those I review.

## Events and notifications

Each change is recorded as an event about the merge request, `gitlab.merge_request.<name>`, and told with a notification of the same kind (but `pipelineFinished`, which is only recorded). Both carry states and references (`team/api!42`), never a title or a comment a colleague wrote. What is told follows my role on the merge request, never the query that brought it: someone else's merge request that a broad query syncs tells nothing, until I am asked to review it. A change seen by the sync and by a merge request opened by its reference is told once, and a new list of sync queries is read once without telling anything.

| Kind | When |
|---|---|
| `ready` | One of mine becomes ready to merge. |
| `pipelineFailed` | The head pipeline of one of mine fails. |
| `pipelinePassed` | The head pipeline passes again after a failure. |
| `pipelineFinished` | The head pipeline of one of mine, or of one I review, finishes: another status or another run that passed, failed or was canceled (its `pipeline` field says which). Recorded only, with no notification of its own: it is the trigger "Pipeline finishes" of an automation, narrowed by that field (`failed`, say). |
| `conflicts` | One of mine starts to conflict with its target branch. |
| `toReview` | I am asked to review a merge request. |
| `newThreads` | Someone opens threads on one of mine (not me, nor a service account). |
| `threadReplied` | Someone (not me, nor a service account) replies in a thread that was already there: any thread of one of mine, or a thread I opened or wrote in on one I review. One notice per merge request and read, however many threads got replies. |
| `commitsPushed` | The head of a merge request moved to new commits: on one I review, unless GitLab says I or a service account pushed; on one of mine, only when GitLab says someone else pushed. |
| `approved` | One of mine is approved. |
| `merged` | A merge request I followed is merged. |
| `closed` | A merge request I followed is closed without being merged. |

Who pushed is read from the note GitLab writes on the merge request ("added 2 commits"), with no other request: until GitLab has written it, a push to one I review is told all the same and a push to one of mine is not. A rebase moves the head too, and is told as a push.

I can mute a kind in the notification settings. A muted notice is neither kept nor shown; its event is still recorded in the journal.

## Where to go next

- [Settings](settings.md): connecting Daive to GitLab.
- [Functions](functions.md): what the code I write reads and writes on a merge request.
- [The sandbox](sandbox.md): trying the plugin against a fake GitLab.
