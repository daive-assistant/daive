# An approved workflow writes without asking

Today a write Claude makes on an outside service asks me at every call, and no setting changes that. A workflow that opens, answers and merges merge requests while I sleep cannot work that way. So what I approve is the workflow: the writes it declares leave without asking, those Claude makes in its sessions included. Anywhere else, Claude still asks.

## Considered options

- **Each action set to automatic, everywhere.** Fewer things to approve, but a session I open to explore could write too.
- **Always ask.** Safest, and nothing runs without me.

## Consequences

- The approval holds for the workflow as I saw it: a change to it asks me again.
- A write it does not declare still asks, and waits for me.
- A merge needs no more than what the workflow asks for, even when it cannot be undone: a migration that drops a column leaves once its QA passes. A workflow that wants me there says so.
- The rule "a write asks" of `CLAUDE.md` changes when this is built, not before.
