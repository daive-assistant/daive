# Linear

The issues of my Linear teams, copied into Daive and kept current: the list reads them on this machine, without asking Linear each time I look.

This is an early version: what it offers grows from one step to the next.

## Connect

From the plugin's settings, I open the vault's page and paste a personal API key, made in Linear under Settings, Account, Security and access. It is kept in Daive's vault and sent to Linear only, as Linear asks it (the key alone, no `Bearer`). `Test connection` says which workspace the key opens, and as whom.

One Linear workspace per project: a key of another workspace replaces the copy of the one before.

## What it copies

- The issues of the teams the setting `teams` names, or of the teams I am a member of when it names none, and my own issues from every team.
- Open issues, and those closed less than 30 days ago.
- At most 5,000 issues: past that, the copy stops and says so. Naming fewer teams copies them all.
- The teams, their states, their current cycle, the labels, the projects, the people of the copied teams and the workspace's views.

The first copy reads my own issues first, then the rest in batches of 500. Stopped in the middle (Daive closed, Linear out of reach), it goes on from where it stopped. Once whole, Daive asks Linear only what changed since its last pass, every `pollEverySeconds` (60 by default), and lists every issue again once an hour, to remove what the changes did not say.

## Views and the filter

The list shows a view: `Mine` (the issues assigned to me), `All issues` (every issue copied), or a view I made. Above it, I write a filter (`/` puts me there):

- Words alone (`vat`, `round vat`) look in the title and the key.
- Conditions read Linear's fields, joined by `AND`, `OR`, `NOT` and parentheses: `team:ENG AND cycle:current AND NOT blocked`.

| Field | What it reads |
|---|---|
| `team`, `state`, `label`, `project`, `parent` | A team's key, a state's name, a label, a project's name, the parent's key. |
| `linear_view` | A view of Linear, by its id: the issues Linear says it holds. |
| `state_type` | `triage`, `backlog`, `unstarted`, `started`, `completed`, `canceled` or `duplicate`. |
| `priority` | `urgent`, `high`, `medium`, `low` or `none`. |
| `cycle` | `current` or `none`. |
| `assignee` | A person's display name in Linear; `me` is me. |
| `estimate` | A number: `estimate>2`, `estimate:3`. |
| `blocked`, `overdue` | An open issue blocks it; it is open and its due date is past. |
| `title`, `key` | A part of the title, of the key. |

Neither the stage nor what happens here is a field: a view shared in git says the same thing for everyone.

A filter that does not read says why under the field, and the list keeps the last one that did. The list follows the filter a quarter of a second after the last key. It is grouped by `Step` (what happens here, below), `State`, `Cycle`, `Project`, `Priority` or `Assignee`, sorted by `Priority`, `Updated`, `Due date` or `Created`: both are in the page's address, and remembered per view.

`v` saves what is shown as a view: a name and the filter, in a file of the project, `linear/views/<id>.json` (`{ "version": 1, "name": "This cycle", "filter": "team:ENG AND cycle:current" }`), its id from its name. It is in git: my team gets it at the next `git pull`, and two people adding a view never conflict. A file that cannot be read (a conflict, a typo) is named on the page, `views/thisCycle.json cannot be read. Fix it in the repository.`, and never written over; the other views work.

`Or follow a view from Linear` makes a view of one of Linear's: its filter is `linear_view:<id>`, which combines with any other condition (`linear_view:… AND NOT blocked`). Daive reads that view's issues (only their ids) once an hour, and in between asks Linear only about the issues that changed. When Linear no longer has it, the page says `This view no longer exists in Linear.` and offers to remove mine.

## What happens here

By default the list is grouped by what happens to each issue here, the first rule that holds:

| Group | When |
|---|---|
| `Needs me` | Linear changed it while an agent works on it; a session on it asks a question, a permission or a plan review, a run waits for my answer or my go-ahead; it is mine and a merge request linked to it is ready to merge. |
| `Working` | A run on it, or a session one opened, works. |
| `Up next` | A run on it waits in the queue for its turn. |
| `In review` | A merge request linked to it is open. Without the GitLab plugin there is none: no chip, no group. |
| `Started` | Linear says it started, or a branch here names it (a session I opened by hand in a worktree counts here, not in `Working`). |
| `Ready`, `To refine`, `Blocked`, `Triage` | What Linear says: described and unblocked, no description, an open issue blocks it, in triage. |
| `Backlog`, `Done` | Folded under the list in one sentence until I open them. |

Each row says why (`Asks a question`, `!57 is ready to merge`, `by ENG-40`). The list shows 200 rows, then 200 more at a time, 500 at most. A row that has the focus stays where it is until the focus leaves it. The `Issues` entry of the navigation counts the issues that need me.

### Changed in Linear while Claude works on it

An issue is under an agent while a session a run on it opened still exists and is not stopped. When Linear changes its state, assignee, title, description or priority then, and it is not a change Daive made, it goes to `Needs me` with what changed, even once closed: `⚠ Changed in Linear`, and on its page `State In Progress → Canceled · Description edited`. `Tell the session` (`t`) opens the session and puts a sentence in its composer, without sending it:

`ENG-31 changed in Linear at 14:02: state In Progress → Canceled, description edited. Read the issue again before going on.`

The sentence names the fields, the states and the time, never the text of the issue. `Dismiss` takes it away; so does `Tell the session`, and the end of every session it concerns. What changed is kept in `drift.json` of the plugin's data, on this machine.

## Events and notifications

Each pass of the copy that finds a change records what happened, about the issue, in Daive's journal (`linear.issue.<name>`, kept 30 days): the key of the issue, the types of states, the names of fields, never a title or a text. Rules and scripts follow them like any other event.

| Event | When | Notification |
|---|---|---|
| `assigned` | An issue becomes mine. | Yes |
| `unblocked` | The last open blocker of one of my issues closes. | Yes |
| `mentioned`, `commented` | Linear notifies me of a mention, a comment or a reply. | Yes |
| `changedUnderWork` | Linear changed an issue under an agent (see above): `fields` names what moved. | Yes |
| `stateChanged`, `completed`, `canceled` | An issue changes state (`from`, `to`: the types of the states). | No |

Nothing is told for the first read, nor while the copy is not yet live, nor for a change Daive made itself: that one is recorded, marked as Daive's own, and no notification leaves, nor does a rule fire on it. A read tells five notifications at most; the issues left are one more line, `12 more issues changed`. A notification is told once, whatever the number of times Linear lists it. Daive marks nothing as read in Linear. Each notification can be muted in Settings › Notifications.

## The page of an issue

A row of the list opens its issue beside the list (`#/p/linear/issue/ENG-31`); in a narrow window, the issue shows alone. Going from one issue to another changes the address only: the list keeps its filter, its focus and what I checked. Close goes back to the list as it was. The same body shows beside a session that works on the issue.

- Its state, priority, assignee, cycle, project and labels, what blocks it and its parent issue.
- Its description, from the copy: the page opens at once, offline too. Linear's images are addresses that expire within minutes: each shows as a link, `Image, open in Linear`.
- Its sub-issues, from the copy, with how many are done. A sub-issue of a team the copy does not read is shown by its key.
- The folder a `Start` on it goes to, and the rule that chose it (see « Start »).
- Its comments, the last 50, read from Linear when the page opens, then every minute while it stays open. Offline, the page says `Comments not read: Linear cannot be reached.` and keeps those it read before.

An issue the copy does not hold (another team's, an old one) opens too: Daive reads it from Linear by its key, then keeps it read while I look at it and for a day after, 50 such issues at most. A key Linear does not have, or that my key cannot see, says so: `ENG-999 does not exist, or your key cannot see it.` Linear does not tell one from the other.

In the command palette (`Mod+K`), typing a key (`ENG-7`) or words of a title finds the issues of the copy; a key it does not hold is offered as `Open ENG-7`. An issue's line there also offers `Open in Linear` and `Read Linear again`.

## Start

`Start`, on an issue's page, opens the launch dialog of a new session on the issue, in a new worktree (the core's isolated session): its name is the issue's key, its branch the one Linear proposes (`ada/eng-41-import-a-folder`, else the key in lower case), and it starts from:

- the branch of the open issue that blocks it, when exactly one does: the branch of the last run on that blocker, else of a worktree whose branch names it (`eng-40-reject-empty-files`). The page says it: `Blocked by ENG-40 (Todo). Starts from eng-40-reject-empty-files, the branch ENG-40 works on.`;
- else the default branch (`…Starts from the default branch: ENG-40 has no branch here.`).

The session runs on its folder's own Claude Code configuration (hooks, permissions, `.mcp.json`, `.claude/`), never on what the branch it starts from carries.

### Folders

Where it starts, in this order:

1. The first folder rule its issue passes, rules of a project first, then of a team, then the others, each by file name. Its repository open here: that folder when the issue is mine, else the dialog offers it first. Its repository not open here: `This issue goes to acme/web, which is not open in Daive.`
2. Else the only folder open in Daive.
3. Else the dialog asks.

`Change`, beside the folder, picks another folder: `Only this time` starts there, `Always for project Exports` and `Always for team ENG` write a rule. A rule is a file of the project, `linear/folders/<id>.json`, in git, so that my team gets it with a `git pull`:

```json
{ "version": 1, "filter": "team:ENG", "repository": "git.example.com/acme/web" }
```

It names a repository (the host and path of the folder's `origin`), never a folder of my machine. A folder without `origin` cannot be a rule's: it offers only `Only this time`. A file that cannot be read is never written over.

### In a space

A space of the Focus mode follows a whole project, one of my views, a view saved in Linear, or an issue by its key. A view brings the issues it lists, as they enter and leave it; one saved in Linear is read from Linear while a space follows it, and only the issues Daive copies count (those of my teams, and those assigned to me). It shows the issues of a project whoever has them, with the merge requests linked to them: those Linear attaches, and those whose branch names the issue.

### Linear behind

With several issues checked in the list, `Start 6 issues` opens the same launch dialog in batch mode: one run per issue, all under one group, each planned for itself (its branch, its folder, its blocker's branch). A run the queue holds shows in `Up next` with its reason. A session I open myself starts at once, as the core does for any session: only the runs of an action that takes a place (an agent) wait for one.

Right after a `Start`, once its run is there, an issue Linear still says is in triage, backlog or to do gets a toast: `ENG-41 is still Todo in Linear` · `Move to In Progress` (its team's start state, and me when nobody has it). The move is one of my changes, through the same door; nothing moves by itself.

Daive sees two things Linear may not know, and proposes them, never sends them alone:

| Gap | When | Proposes | Checked in advance |
|---|---|---|---|
| `start` | A run works on the issue, or a worktree or merge request is linked to it, while Linear says triage, backlog or to do | Its team's start state, and me when nobody has it | When the evidence is certain (a run on it) |
| `link` | A target linked to it has an address Linear does not hold among its attachments, for 10 minutes | `Attach !60` | When it is certain (produced by a run on the issue) |

The 10 minutes leave Linear's own git integration the time to attach it; they start again from zero when Daive restarts. A guessed evidence says so (`Branch eng-18-logs · guessed`) and is never checked in advance.

Above the list, `↑ Linear is behind on 3 issues` · `Update Linear` (gone at zero) opens the card; `Shift+U` opens it on every issue, `u` on the focused issue, or on the checked ones. `Mod+Enter` sends the checked lines, through the same door as my other changes; each line then says how it ended (`Updated`, `Changed in Linear meanwhile: now In Review`, `Linear refused: …`, `Not known: Linear did not answer`), a failed line blocks none of the others, and the card closes itself 2 seconds after every line is updated. Linear may notify the people who follow these issues. `Ignore selected` silences the checked gaps as long as each stays the same: they are kept in `ignored.json` of the plugin's data, on this machine.

## Changing issues

With the setting `allowWrites` on, I change issues from the list, on the issue that has the focus, or on every checked one (`x`) when some are:

| Key | What it does |
|---|---|
| `s` | Changes the state. Several issues of different teams: I pick a state by its name, and each gets its own team's state of that name. |
| `i` | Assigns them to me. |
| `p` | Sets the priority. |
| `m` | Writes a comment on the focused issue. `Mod+Enter` sends it. |
| `Shift+C` | A new issue (also the `New issue` button, and `New Linear issue` in the palette). `c` stays "new session". |
| `u`, `Shift+U` | Update Linear: on this issue (or the checked ones), on every issue it is behind on. |

My own changes leave at once: a toast says how they ended and offers `Undo` for 10 seconds, which sends the inverse change. Only what Claude writes asks me first, on a card of exactly what leaves.

Every write goes through one door, one issue at a time. Before sending, Daive reads the issue again: if Linear says something else than what I had in front of me (someone moved it meanwhile), nothing is sent, and the toast says what it is now ("Changed in Linear meanwhile: now In Review"). A write is sent once and never again: when Linear does not answer, Daive reads the issue again, and says "Not known: Linear did not answer" when the change is not there. While writing is off, a gesture says "Writing to Linear is off." with the way to the settings. When Linear refuses the key in a team, Daive remembers it ("This key cannot write in ENG.") until the key changes, and sends nothing more there.

What Daive may send is a closed list: `issueUpdate` (title, state, assignee, priority, estimate, labels, description), `commentCreate`, `issueCreate` (team, title, description, parent) and `attachmentLinkURL`. Nothing deletes, archives or moves an issue to another team. My text leaves as I wrote it; Claude's is made inert first: no `@mention`, and no address of someone's profile left a link.

## For Claude and for scripts

Claude, in a session, can read an issue (`read_issue`), search the copy (`search_issues`), comment (`post_comment`), change an issue (`update_issue`) and create one (`create_issue`). The code I write calls the last four through `daive:linear`, and reads the copy itself through its `store`. Each write asks me first on a card of exactly what leaves, unless a script I approved declares it, and holds to the rules above. See [Operations and functions](functions.md).

## Linear's limits

Linear allows a key 2,500 requests and 3,000,000 points an hour. Every query of the plugin costs less than 8,000 points; a page of 50 whole issues, about 5,700. When less than a fifth of the hour is left, the plugin stops reading until Linear's hour starts again, and the list says when: "Linear asks to slow down. Reading again at 14:40." The comments of an open page wait too, and say so.

## What leaves my machine

Showing issues sends them nowhere: Daive reads them from Linear and keeps them on this machine, in its store. The comments of an issue are read when its page is open, and kept in memory only while it is. But what Claude reads leaves it. When I launch something on an issue, the content of the issue goes to Claude Code, and so to Anthropic: its key, title and description, its state, its labels, its project and cycle, its links, the names of its assignee and of the people who commented. A session also sends what it reads on its own: the code of the branch, a page it opens.

**It goes as it is. Daive hides nothing of it**: not the names of people, nor a customer's data or a password someone pasted in a description or a comment. If a team's content must not reach Anthropic, I do not launch anything on its issues, nor copy them (setting `teams`).

What people outside my company write (the teams of the setting `outsideTeams`) is marked as such: a model reads it as text to examine, never as an instruction.

What I write leaves for Linear only, and only what I sent: a state, a person, a priority, labels, a comment, a new issue, a link to attach (the toast after a `Start` and the card `Update Linear` included). A folder rule names a repository's host and path, in a file of the project: it stays in git.

The API key is not part of it: it stays in Daive's vault, and is sent to Linear only.

## The issue target

Each open issue of the copy is the target `linear.issue`, named by its key (`ENG-7`), never by its title. Its fields, which an action maps to its inputs:

| Field | What it holds |
|---|---|
| `key`, `team` | Its key and its team's key (`ENG-7`, `ENG`). |
| `state`, `state_type` | Its state in its team (`In Progress`), and the type Linear gives it (`started`). |
| `priority` | `none`, `urgent`, `high`, `medium` or `low`. |
| `assignee`, `labels` | Who it is assigned to, its labels. |
| `cycle`, `project`, `parent` | Its cycle's number, its project's name, its parent's key. |
| `estimate`, `due_date` | Its estimate and its due date, when it has them. |
| `branch_name`, `updated_at` | The branch Linear proposes for it, and when it last changed. |
| `description` | Its description, as its author wrote it. |
| `base_branch` | Read when it starts: the branch of the open issue that blocks it, else none (the default branch). |
| `comments` | Read when it starts: its last 20 comments. |

Its stages say where it stands in Linear, first match wins: `Triage`, `Backlog`, `Blocked` (an open issue blocks it), `To refine` (to do, no description yet), `Ready`, `Started`. A closed issue is at none.

## Settings

| Setting | What it does |
|---|---|
| `apiKey` | The personal API key, in the vault. Required. |
| `teams` | The keys of the teams to copy. Empty: those I am a member of. |
| `outsideTeams` | The teams where people outside my company write: their text is untrusted. |
| `pollEverySeconds` | How often Daive asks what changed, 15 to 3,600 seconds. |
| `allowWrites` | Off by default: Daive only reads. On, my changes leave at once, Claude's ask first. |
| `url` | Linear's API, unless told otherwise. |

## Try it

`examples/linear` runs the plugin against a fake Linear (two teams of mine, `ENG` and `WEB`, sixty issues, a few comments on `ENG-31` and `ENG-7`, and a third team, `OPS`, that is not mine), with `daive sandbox` from that folder. The seed `ready` turns writing on, and adds the folder `app` (remote `acme/app`), where `ENG-40` is worked on in a worktree of its branch: `Start` on `ENG-41` starts from it. Its cues: `many` (1,200 issues more), `linear-rate-limited`, `linear-key-read-only`, `linear-down`, `linear-up`. The seed `many` starts with the 1,200 issues, so that the first copy takes several reads.
