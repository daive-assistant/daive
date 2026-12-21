# Launching an agent from an automation

An automation is a rule of Daive's **Automations** page: when an event happens (a pipeline finishes, a merge request changes, a run fails), it launches an action, such as one of my agents, on what the event is about. The run is the same as one I start by hand, and its page says which automation launched it.

## Dry run, asks me first, or alone

An automation starts in one of three ways:

- **Dry run** (the default of a new automation, when its action can run dry, as an agent does): each time the event happens, its run starts on its own, and every write it would make through Daive is held and shown under the automation's **Dry runs**, never sent. After 5 dry runs I have not looked at, it stops: what happens meanwhile is skipped, and one notification tells me, once. **Seen** lets it go on.
- **Asks me first**: each time the event happens, its run waits for my go-ahead in the queue of **Runs**, and a notification tells me. I approve it or remove it.
- **Alone**: the launch starts without me. I choose it per automation, knowing what it means. My yes holds for what I saw: when the agent's file changes (my edit, a `git pull`), or the automation's inputs, events or workspace, the automation asks me again (**Asks me again**), and a notification tells me at once. Undo the change, and it starts alone again.

**Go live** (`l` on the automation's page) takes a dry run out of it. It shows the proofs first: its dry runs, the writes they held, those that failed, what they cost, and whether the action changed since the last one. I choose **Ask me before each run** or **Alone**, and its next run writes for real. **Undo** right after makes it a dry run again, and so does **Dry run again** on the Automations page later. Only I take an automation live.

Limits hold back an automation that acts alone: a number of starts per day and per automation, per run, places of the queue at once, in a row, never twice on the same target, and a pause for all of them (Settings › Automations). During the pause or with its places taken, its run waits in the queue; past its starts of the day, it waits there for my go-ahead; too many in a row or in one run, it is skipped, saying why. An automation never fires on what Daive wrote itself, such as a review it posted, nor on an event older than the automation.

## Launched alone: my default permission mode at most

A session opened by an automation acting alone has nobody to answer it. So it runs in my **default permission mode at most**, whatever the agent says: an agent set to **Auto** asks me before it runs a command, as it would for a new agent. An automation I released myself (I approved its waiting run) keeps the agent's autonomy, because I said yes to that launch.

## A write asks me

An agent an automation launched cannot write outside Daive without me. When it calls an operation that writes, such as posting a review on GitLab, the run waits and tells me: the card shows exactly what will leave, and nothing sends it before my yes. An automation acting alone changes nothing to that: its run waits for my yes as well. A dry run does not ask: it holds the write, keeps what would have left on the run's page, and sends nothing.

A script is the one exception: the writes its `script.json` declares leave without a card once I approved its folder, whoever launched it, an automation acting alone included. I approved those writes with the folder; any other write it calls shows its card, and the run waits for my yes. See the scripts docs, "Automations and what runs alone".

What Claude Code runs itself in the session (a `git push` through its terminal) is not an operation of Daive: the permission mode above governs it, which is why a run launched alone never runs a command without asking.
