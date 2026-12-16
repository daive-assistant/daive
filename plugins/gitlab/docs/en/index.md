# GitLab

The GitLab plugin shows my open merge requests, and those I review, from my own GitLab instance. It only reads: it never writes to GitLab, and a token with the `read_api` scope is enough.

## What it does

- A **Merge requests** page lists my open merge requests, written by me or assigned to me, and those I am asked to review. Each one sits in a **stage** that says what it waits for.
- A **merge request page** (`/p/gitlab/mr/<group>/<project>!<number>`) shows its description, its commits, the jobs of its head pipeline and its threads. A merge request can also be opened by its reference or its GitLab link, even when no list holds it: once read, it is kept up to date while its page is read (50 such merge requests at most), and until a list holds it.
- **Views** are lists I make with a filter (`label:backend AND NOT draft`). Each view is read from GitLab on its own, so a view can hold merge requests the main list does not.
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

Each change is recorded as an event about the merge request, `gitlab.merge_request.<name>`, and told with a notification of the same kind. Both carry states and references (`team/api!42`), never a title or a comment a colleague wrote. A change that a view and my lists both see is told once.

| Kind | When |
|---|---|
| `ready` | One of mine becomes ready to merge. |
| `pipelineFailed` | The head pipeline of one of mine fails. |
| `pipelinePassed` | The head pipeline passes again after a failure. |
| `conflicts` | One of mine starts to conflict with its target branch. |
| `toReview` | I am asked to review a merge request. |
| `newThreads` | Someone opens threads on one of mine (not me, nor a service account). |
| `approved` | One of mine is approved. |
| `merged` | A merge request I followed is merged. |
| `closed` | A merge request I followed is closed without being merged. |

I can mute a kind in the notification settings. A muted notice is kept and not shown.

## Where to go next

- [Settings](settings.md): connecting Daive to GitLab.
- [The sandbox](sandbox.md): trying the plugin against a fake GitLab.
