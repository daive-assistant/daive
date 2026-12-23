# Following a channel

An agent of mine reads what is written in a channel each time it is quiet again, keeps a brief up to date and proposes replies. In the morning I read ten lines rather than two hundred messages.

## Follow one

**Follow a channel** (`f` on the page **Slack**) asks for:

- **Channel**: one I am in. A direct message cannot be followed.
- **Agent**: one of mine that works on a Slack channel, gives a `summary` back and does not have `slack.post_reply` among its tools. When I have none, **Make one from the template** opens the template **Follow a channel** of the agents: I can change its text, its model and its tools, as for any agent of mine. One I change later so that it may not follow a channel any more stops reading: the channel says why, and I pick another or change it back.
- **Folder**: a workspace, which the agent may read to answer a question.
- **When it is read**: once the channel is quiet for 1 minute, and at the latest 5 minutes after the first message. Twenty messages in two minutes make one reading, not twenty.
- **At most**: 40 readings a day. Past it, a reading waits for my go-ahead.

Then I say **whether it starts alone**. Until I do, each reading waits for my go-ahead, in Up next. Only I can say so, and changing the agent, the folder, the pace or the cap asks me again.

Following a channel is one of Daive's automations: it is listed with the others, and the pause of the automations, the caps and Claude's quota hold it as they hold them.

## Its page

- **Where it stands**: the brief, when it was written, and the run that wrote it. **What changed** compares it with the one before.
- **Proposed replies**: each says which thread it answers and why. I correct it in its field, then **Send as me** (`Mod+Enter`), or **Dismiss** (`e`). See [Replying](index.md#replying) for what sending needs.
- **Live**: the messages of the channel, as they arrive.
- **Pause** stops the readings and keeps all the rest. What is written meanwhile is not read when I resume, nor is what a reading I stopped had to read: the page says `12 messages not read yet`, and the next message has them read with it.

A reply leaves the list by itself when I answer the thread, from Slack or from here. When someone else writes in the thread, it stays and says `The thread moved since.` One I dismissed does not come back until someone writes there again. A reply the agent proposes for a thread of another channel is dropped. 20 are kept at most.

A message written while the agent reads is read by the next reading: nothing is skipped, and a few messages may be read twice. When a reading fails, the brief stays as it was, with its time, and the next one reads from the same point.

## What it costs, and where it goes

Each reading is a run of my agent: it uses my Claude plan, or my API key, as any session does. The quiet, the longest wait, the cap of the day and the agent's model keep it down.

At each reading, what was written in the channel since the last one goes to Anthropic, with who wrote it. When the channel is shared with another organization, what they write goes too. See [What leaves my machine](index.md#what-leaves-my-machine).

## Stop following

**Stop following**, in the channel's settings, erases:

- the file of the channel: its brief, the one before, and its replies;
- its automation, and my yes to start alone;
- the messages that wait to be read, and the readings that wait to start.

It does not erase:

- the runs of its readings, which hold the briefs and the replies they gave: they leave 30 days after their end, unless Settings › Runs says otherwise;
- the conversations Claude Code keeps on this machine, which hold the messages the agent read;
- what happened in the channel, by references and without a word of it, kept 30 days;
- the agent, a file of the project;
- what Anthropic received, under the terms of my account with them;
- anything in Slack.

Followed again, the channel starts from nothing: the brief before does not come back.
