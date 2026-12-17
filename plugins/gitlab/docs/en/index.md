# GitLab

The GitLab plugin shows my open merge requests, and those I review, from my own GitLab instance, or whichever open merge requests I tell it to sync. It only reads: it never writes to GitLab, and a token with the `read_api` scope is enough.

## What it does

- **What is synced** is set by queries in the settings (`author:@me`, `project:team/api AND label:backend`): Daive reads the open merge requests any of them keeps, and nothing else. By default, those I wrote, those assigned to me and those I review. See [Settings](settings.md).
- A **Merge requests** page lists the synced merge requests: **My merge requests** (written by me or assigned to me) and **To review** (I am one of the reviewers). Each one sits in a **stage** that says what it waits for.
- A **merge request page** (`/p/gitlab/mr/<group>/<project>!<number>`) shows its description, its commits, the jobs of its head pipeline and its threads. A merge request can also be opened by its reference or its GitLab link, even when it is not synced: once read, it is kept up to date while its page is read (50 such merge requests at most), and until the sync holds it.
- **Views** are lists I make with a filter (`label:backend AND NOT draft`), in the same language as the sync queries. A view reads nothing from GitLab: it shows the synced merge requests its filter keeps, and its editor counts them exactly. To see others in a view, I add a sync query that brings them.
- **Notifications** and **events** tell me when something changes (a pipeline fails, a review is asked, a merge request is merged). The first read after a restart tells nobody.
- The **Data sources** tab (Settings) shows what the plugin reads, when it last read it, and lets me refresh it.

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

## Events and notifications

Each change is recorded as an event about the merge request, `gitlab.merge_request.<name>`, and told with a notification of the same kind (but `pipelineFinished`, which is only recorded). Both carry states and references (`team/api!42`), never a title or a comment a colleague wrote. What is told follows my role on the merge request, never the query that brought it: someone else's merge request that a broad query syncs tells nothing, until I am asked to review it. A change seen by the sync and by a merge request opened by its reference is told once, and a new list of sync queries is read once without telling anything.

| Kind | When |
|---|---|
| `ready` | One of mine becomes ready to merge. |
| `pipelineFailed` | The head pipeline of one of mine fails. |
| `pipelinePassed` | The head pipeline passes again after a failure. |
| `pipelineFinished` | The head pipeline of one of mine, or of one I review, finishes: another status or another run that passed, failed or was canceled (its `pipeline` field says which). Recorded only, with no notification of its own: what reacts to it can narrow it by that field. |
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
- [The sandbox](sandbox.md): trying the plugin against a fake GitLab.
