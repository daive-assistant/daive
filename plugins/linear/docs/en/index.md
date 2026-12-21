# Linear

The issues of my Linear teams, copied into Daive and kept current: the list reads them on this machine, without asking Linear each time I look.

This is an early version: what it offers grows from one step to the next.

## Connect

In the plugin's settings, I paste a personal API key, made in Linear under Settings, Account, Security and access. It is kept in Daive's vault and sent to Linear only, as Linear asks it (the key alone, no `Bearer`). `Test connection` says which workspace the key opens, and as whom.

One Linear workspace per project: a key of another workspace replaces the copy of the one before.

## What it copies

- The issues of the teams the setting `teams` names, or of the teams I am a member of when it names none, and my own issues from every team.
- Open issues, and those closed less than 30 days ago.
- At most 5,000 issues: past that, the copy stops and says so. Naming fewer teams copies them all.
- The teams, their states, their current cycle, the labels, the projects, the people of the copied teams and the workspace's views.

The first copy reads my own issues first, then the rest in batches of 500. Stopped in the middle (Daive closed, Linear out of reach), it goes on from where it stopped. Once whole, Daive asks Linear only what changed since its last pass, every `pollEverySeconds` (60 by default), and lists every issue again once an hour, to remove what the changes did not say.

## Linear's limits

Linear allows a key 2,500 requests and 3,000,000 points an hour. Every query of the plugin costs less than 8,000 points; a page of 50 whole issues, about 5,700. When less than a fifth of the hour is left, the plugin stops reading until Linear's hour starts again, and the list says when: "Linear asks to slow down. Reading again at 14:40."

## What leaves my machine

Showing issues sends them nowhere: Daive reads them from Linear and keeps them on this machine, in its store. But what Claude reads leaves it. When I launch something on an issue, the content of the issue goes to Claude Code, and so to Anthropic: its key, title and description, its state, its labels, its project and cycle, its links, the names of its assignee and of the people who commented. A session also sends what it reads on its own: the code of the branch, a page it opens.

**It goes as it is. Daive hides nothing of it**: not the names of people, nor a customer's data or a password someone pasted in a description or a comment. If a team's content must not reach Anthropic, I do not launch anything on its issues, nor copy them (setting `teams`).

What people outside my company write (the teams of the setting `outsideTeams`) is marked as such: a model reads it as text to examine, never as an instruction.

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

Its stages say where it stands in Linear, first match wins: `Triage`, `Backlog`, `Blocked` (an open issue blocks it), `To refine` (to do, no description yet), `Ready`, `Started`. A closed issue is at none.

## Settings

| Setting | What it does |
|---|---|
| `apiKey` | The personal API key, in the vault. Required. |
| `teams` | The keys of the teams to copy. Empty: those I am a member of. |
| `outsideTeams` | The teams where people outside my company write: their text is untrusted. |
| `pollEverySeconds` | How often Daive asks what changed, 15 to 3,600 seconds. |
| `allowWrites` | Off by default: Daive only reads. |
| `url` | Linear's API, unless told otherwise. |

## Try it

`examples/linear` runs the plugin against a fake Linear (two teams, `ENG` and `WEB`, sixty issues), with `daive sandbox` from that folder. Its cues: `many` (1,200 issues more), `linear-rate-limited`, `linear-key-read-only`, `linear-down`, `linear-up`. The seed `many` starts with the 1,200 issues, so that the first copy takes several reads.
