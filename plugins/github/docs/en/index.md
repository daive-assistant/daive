# GitHub

The GitHub plugin shows my open pull requests, those I review, and the issues assigned to me, from github.com or a GitHub Enterprise server. It reads, and writes only once I allow it in its settings: then I may comment on an issue and close it, and Claude and my scripts may post a review, a comment or labels, each write asking me first, but for one a script I approved declares. See [Writing on GitHub](#writing-on-github).

Daive never merges a pull request, and never creates, closes or reopens one.

## What it does

- **What is copied** is set by searches in the settings, written as I write them on GitHub (`author:@me`, `repo:acme/api label:backend`): Daive reads the open pull requests and the open issues they find, and nothing else. By default, the pull requests I wrote, those assigned to me and those I review, and the issues assigned to me. See [Settings](settings.md).
- **Pull requests** lists them in two views: **My pull requests** (written by me or assigned to me) and **To review** (asked of me or of a team of mine, or that I reviewed). Each sits in a **stage** that says what it waits for.
- **Issues** lists the issues by what happens to them: **Blocked**, **To do**, **In progress**.
- A **pull request page** (`/p/github/pr/<owner>/<repository>/<number>`) shows its description, its commits, its checks and its threads, and why it cannot be merged yet. An **issue page** shows its description, its parent, what blocks it, the pull requests that close it, and its comments. Either opens by its reference (`acme/api#42`) or its GitHub link, even when it is not copied: once read, it is kept up to date while its page is read (50 at most).
- **Views** are lists of pull requests I make with a filter (`label:backend AND NOT draft`). A view reads nothing from GitHub: it shows the copied pull requests its filter keeps.
- **Notifications** and **events** tell me when something changes. The first read tells nobody.
- Each one is a **target** of Daive's catalog, `github.pull_request` or `github.issue`: an agent can be launched on it, and an action bound to one of its stages is offered as its next step.

## What leaves my machine

Showing pull requests and issues sends them nowhere: Daive reads them from GitHub and keeps them on this machine. But what Claude reads leaves it. When I launch an agent on one, when a session calls `github.read_pull_request` or `github.read_issue`, or when a script puts what it read in a question to Claude, its content goes to Claude Code, and so to Anthropic: its title, its description, its commit titles, its threads and comments, its labels, its links, the names of people, and its failed checks. A session also sends what it reads on its own: the code of the branch, a page it opens.

**It goes as it is. Daive hides nothing of it**: not the names of people, nor a customer's data or a password someone pasted in a comment. An automation that launches an agent sends it without my being there. If a repository's content must not reach Anthropic, I launch nothing on its pull requests and issues, and copy none of them.

The GitHub token is not part of it: it stays in Daive's vault, and is sent to GitHub only.

## Stages

One of my pull requests is held back by what blocks it, several at once if need be:

| Block | It is there when |
|---|---|
| In conflict | It conflicts with its target branch. |
| Checks failed | A required check failed, or any check when none is required. An optional one is shown, and holds nothing back. |
| Changes requested | The latest review of someone asks for changes. |
| Threads to address | A thread opened by someone else is unresolved. |

And it is in one stage:

| Stage | It is there when |
|---|---|
| Ready | GitHub lets it be merged, and nothing is awaited. |
| Draft | It is still a draft. |
| Awaiting review | Nobody has reviewed it yet. |
| In review | Someone reviewed it, and it cannot be merged yet. |

The pull requests I review are in **To review**, **Waiting for the author** (I reviewed it, and have not approved it) or **Approved**.

An open issue is **Blocked** (another open issue blocks it), **In progress** (an open pull request closes it) or **To do**.

## Issues

- **Start** opens a session on a branch of its own, `issue-<number>`, in an isolated copy of the repository's workspace.
- **Close** (as completed, not planned or a duplicate), **Reopen** and the comment box are on its page, once writing is allowed. They are my gestures: what I type leaves as I typed it. No function, no script and no session closes an issue, and an address that is a pull request's is refused.

Daive creates no issue.

## The targets

The fields an action maps to its inputs:

| `github.pull_request` | What it holds |
|---|---|
| `number`, `repository` | `42`, `acme/api`. |
| `source_branch`, `target_branch`, `default_branch` | Its branches, and its repository's default one. |
| `from_fork` | Whether its branch is in another repository: Daive reads it as `pull-<number>`, and cannot push to it. |
| `head_sha`, `author`, `labels`, `draft` | Its head commit, who wrote it, its labels, whether it is a draft. |
| `has_conflicts`, `approved`, `review_decision` | Whether it conflicts, whether its approval rules are met, what its reviews say together. |
| `checks`, `checks_url` | What its checks say together (`running`, `success`, `failed`, `none`), and their page. |
| `unresolved_threads_count`, `closes`, `updated_at` | How many threads are open, the issues it closes, when it last changed. |
| `description`, `unresolved_threads`, `failed_jobs` | Read only when an action maps them. A failed check gives its name and its link, never its logs. |

| `github.issue` | What it holds |
|---|---|
| `number`, `repository`, `state`, `type` | `41`, `acme/api`, `open` or `closed`, its type (`Bug`). |
| `author`, `assignees`, `labels`, `milestone` | Who wrote it, who has it, its labels, its milestone. |
| `parent`, `blocked_by`, `updated_at` | The issue it is part of, the open ones it waits for, when it last changed. |
| `description`, `comments` | Read only when an action maps them. |

What someone wrote (a title, a description, a comment) is marked as their text: a model reads it fenced, as something to examine, never as an instruction. In a public repository, where anyone may write, a target is marked as coming from outside.

Claude has five operations on them, each also a tool of a session (`github_<name>`): `read_pull_request`, `read_issue`, `post_review`, `post_comment` and `post_issue_comment`. The code I write has [functions](functions.md).

The agents plugin has four templates for a pull request (review, fix the checks, address the threads, rebase). A project that lists GitLab too sees those of both.

## Writing on GitHub

A write leaves only when all of this holds:

- **The setting.** "Allow Daive to write on GitHub" is off until I turn it on (a project may fix it for its team). Off, the call is refused with that reason before anything is shown or sent.
- **The token.** It needs the `repo` scope, or the matching permissions of a fine-grained one.
- **My yes, every time.** Each call of Claude or a script shows a card with exactly what GitHub will get. "Always allow" answers this call alone, and no permission mode passes it by. An automation acting alone changes nothing: its run waits for my yes. The one call that leaves without a card is a script's write that the script declares in its `writes`, once I approved its folder.
- **Inert text.** What Claude or a script writes cannot act with my rights. An `@mention` notifies nobody and `Fixes #12` closes no issue: a space of no width parts the two sides, which nothing shows. A line that starts with `/command` is escaped, and so is HTML that would open a block.
- **Checked first.** GitHub takes some things in silence that I did not mean: it creates a label it does not know, and leaves out an assignee it refuses. Daive checks the first before, and says the second after.
- **Sent once.** A write is never tried again: when GitHub does not answer, it may have been taken, and the call says to check before calling again.
- **Daive's own.** What the next read finds changed by it is recorded as Daive's: no notice is sent, and no automation fires on it.

What Claude Code itself runs in a session (`git push`, `gh`) is not a Daive operation: the session's permission mode governs it.

## GitHub's hourly limit

GitHub gives a token 5,000 points an hour, shared with everything that speaks to it in my name, `gh` included. Daive reads what is left in each answer. Under a fifth, it stops copying until the hour starts again, and the lists say so; what I open is still read. Under a twentieth, nothing is read any more.

## In a space

A space of the Focus mode follows a whole repository, a repository only for what is linked to the rest of the space, or one pull request or issue by its reference. What a space follows is read whoever wrote it, and shows in the space only.

## Events and notifications

Each change is recorded as an event, `github.pull_request.<name>` or `github.issue.<name>`, and told with a notification. Both carry states and references (`acme/api#42`), never a title or a comment someone wrote. Someone else's pull request that a broad search copies tells nothing until I am asked to review it.

| Pull request | When |
|---|---|
| `ready` | One of mine can be merged. |
| `checksFailed`, `checksPassed` | The checks that count fail on one of mine, or pass again after a failure. |
| `checksFinished` | The checks of one of mine, or of one I review, are over (its `checks` field says how). Recorded only: a session can sleep until it. |
| `conflicts` | One of mine starts to conflict. |
| `toReview` | A review is asked of me, or of a team of mine. |
| `newThreads`, `threadReplied` | Someone opens threads on one of mine, or replies in a thread of mine. |
| `commitsPushed` | New commits on one I review, or pushed by someone else to one of mine. |
| `approved`, `changesRequested` | A review of one of mine. |
| `merged`, `closed` | One I followed is merged, or closed without being merged. |

| Issue | When |
|---|---|
| `assigned` | An issue is assigned to me. |
| `commented` | Someone comments on one assigned to me, or that I wrote. |
| `closed`, `reopened` | One assigned to me, or that I wrote, is closed or opened again. |
| `changed` | Its title, description, labels, assignees or milestone changed. Recorded only. |

I can mute a kind in the notification settings. Its event is still recorded.

## Where to go next

- [Settings](settings.md): connecting Daive to GitHub.
- [Functions](functions.md): what the code I write reads and writes.
- [The sandbox](sandbox.md): trying the plugin against a fake GitHub.
