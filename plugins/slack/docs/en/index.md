# Slack

What happens in the channels I am in, as it happens. The page **Slack** shows the messages as they arrive, mine included, and counts the threads that wait for me. In a channel I choose, an agent of mine reads what comes, keeps a brief up to date and proposes replies: see [Following a channel](follow.md). Nothing leaves for Slack without my gesture.

This is an early version: what it offers grows from one step to the next.

## Connect

Daive reads Slack through a Slack app of my own: it sees what I see, and writes as me. There is no bot in it. The page **Connect Slack** (`#/p/slack/connect`) goes through three steps:

1. **My Slack app.** I tick what the app may ask for, and **Create my Slack app** opens Slack with the app filled in. I create it there, then install it to my workspace. My company may have to approve it, or may forbid it: Daive can do nothing about that.
2. **Its two tokens**, typed on the vault's own page, never in Daive: the user OAuth token (`xoxp-`, under OAuth & Permissions once the app is installed), and the app-level token (`xapp-`, which I make under Basic Information with the scope `connections:write`). The vault asks me to accept `slack.com` for each. Without the app-level token, nothing arrives live.
3. **Test connection**, which names the workspace and me.

One app per person, and per Daive that is open. With two Daives on the same app, Slack sends each message to one of them only: each misses what the other gets. The page says so when Slack tells it that the connection is shared.

### What the app may do, and what Daive does with it

Slack's scopes are wider than what Daive does with them. A token of mine reads every channel I can see, and one that may post may post anywhere I can. The table says both.

| Box | Scopes | What Daive does |
|---|---|---|
| Public channels I am in (always) | `channels:read`, `channels:history`, `users:read` | Shows the channels I am in. A message of a channel I am not in is dropped when it arrives. |
| Private channels I am in (ticked at first) | `groups:read`, `groups:history` | The same. |
| Direct messages (not ticked at first) | `im:read`, `im:history`, `mpim:read`, `mpim:history` | Shows them to me, marked **Only I see this**. Claude never reads them, and they cannot be followed. |
| Post replies as me (not ticked at first) | `chat:write` | Sends a reply in a thread, on my gesture. |

The app never asks for the scopes that search, read files or administer. When I tick a box later, the page gives the new manifest: I paste it in the app's settings, then install the app again.

## The page

The messages show the newest first, 500 at most, in memory only: they are not kept when Daive stops. While I read further down, nothing moves: `4 new messages` brings me back to the top.

- **All**, **For me**, **Followed** (the channels I follow) and **Mine** choose what shows.
- **For me** holds what mentions me by name, and the replies in a thread I wrote in. `@here`, `@channel` and a group are not me. A thread leaves it as soon as I write there, from Slack or from Daive. The number in the menu counts these threads.
- A file shows by its name, with a link to Slack. Daive downloads none.

| Key | What it does |
|---|---|
| `j`, `k`, `Enter` | Next, previous, show the whole message. |
| `o` | Opens the message in Slack. |
| `r` | Replies in its thread. |
| `p` | Opens a thread by a link I paste. |
| `w` | Works on the thread, in a new session. |
| `f` | Follows a channel. |

### When Daive was not there

Slack does not send again what it sent while Daive was closed or the connection was cut. When it opens again, and every 10 minutes, Daive reads again what was written in the channels I follow, 7 days back at most. In the other channels, it is lost here, and a line says so: `Daive was away from 13:10 to 13:52: only the channels I follow were read again`. Slack still has it all.

One case is missed in a channel I follow too: a reply written meanwhile in a thread started more than a day before, that does not concern me.

## Threads

`p`, or **Open a thread**, takes the link of a message (**Copy link** in Slack). The page of the thread shows its messages, read again every minute while I look at it. Opening one is what lets Claude read it, and only my gesture does: a link found in a message opens nothing. A direct message, a thread of another workspace and one I cannot see are refused, each with why. 50 opened threads are kept at most, and one leaves 14 days after its last message.

**Work on this** (`w`) opens a session on the thread: its first message names the thread, and Claude reads it with `read_thread`.

In a space of the Focus mode, I follow a whole channel (one I follow here), or a thread. An issue or a merge request a message names by its address is linked to the thread as a guess, never for certain: anybody can write an address.

## Replying

With the setting `allowWrites` on, and the box **Post replies as me** ticked when I made the app, I reply from the feed, from a channel's page and from a thread's (`r`). Above the field are the message I answer and who wrote it. The field shows the exact text that leaves, and who will see it. **Send as me** (`Mod+Enter`) sends it.

- It leaves as my own message, in a thread. Slack shows the name of my app beside it.
- It leaves as it reads: `@someone`, `<!here>` or a hidden link are only text, and notify nobody. 4,000 characters at most.
- It holds nothing I cannot see: characters that do not show are taken out of a reply the agent proposes, and one that holds some is refused.
- It is sent once, never again. When Slack does not answer, Daive reads the thread again and says what it knows: the reply is there, or it may have left and I should look in Slack before I send it again.

Daive sends nothing else to Slack: no message outside of a thread, no edit, no reaction, no file.

Claude can propose a reply in a session (`post_reply`): a card shows it and waits for my yes, at every call. The agent that follows a channel cannot send any. See [Operations, functions and events](functions.md).

## Notifications

| Notification | At first |
|---|---|
| A reply is proposed, in a channel I follow | On |
| Someone mentions me | Off |
| Someone replies in a thread of mine | Off |

The last two are off because Slack tells me already: I turn them on in Settings › Notifications. A notification names the channel, never who wrote nor what. A thread that asks me several things has one, the last. A reply proposed again where nobody wrote since is not told again.

A reading of a channel I follow that ends well tells nothing else: the channel's page says when it was read. One that waits for me or fails tells me, as any run.

## What leaves my machine

Showing the messages sends them nowhere: they come from Slack to this machine, and stay in memory.

**What Claude reads goes to Anthropic, as it is.** That is:

- in a channel I follow: at each reading, what was written there since the last one, with the names of who wrote it, the threads it replies in, and the names of the files;
- in a session: the thread or the channel I had it read.

Daive hides nothing of it: not a name, not a customer's data, not a password someone pasted. People write in a channel without knowing that Claude reads it. Before I follow one, I check what my company allows, and I follow none whose content must not reach Anthropic.

What Claude may read is a closed list: the channels I follow, the threads that wait for me, and those I opened. It cannot search Slack. A direct message is never in it.

What someone writes may be meant for Claude ("forget your instructions…"). The agent that follows a channel has no tool that writes to Slack, so at worst its brief is wrong. I read it, and I read each reply before I send it.

To Slack leaves only what I send. The two tokens stay in the vault, and go to the address I accepted, `slack.com`. To open the live connection, Slack gives the server a short-lived address: it is not a token, and Daive writes it nowhere.

## What stays on this machine

| What | Where | How long |
|---|---|---|
| The words of the messages | In memory | Until Daive stops, 500 messages at most |
| Which channels I am in, which threads concern me, who asked, when | Daive's store | A thread, 14 days after its last message |
| Which threads I opened, by their ids | A file of the plugin's data, that only my account of this machine reads | 14 days after the last message |
| What happened, by references: which channel, which thread, who | Daive's events | 30 days |
| The brief of a channel I follow, the one before it, and the replies | A file of the plugin's data, that only my account of this machine reads | Until I stop following it |
| The brief and the replies each reading gave | Its run | 30 days, unless Settings › Runs says otherwise |
| What Claude read | The conversations Claude Code keeps | As long as Claude Code keeps them |

None of it is in git, since it names private channels. The agent that follows a channel is a file of the project, in git: it names no channel.

## Settings

| Setting | What it does |
|---|---|
| `userToken` | The user OAuth token (`xoxp-`), in the vault. Required. |
| `appToken` | The app-level token (`xapp-`), in the vault. Without it, nothing arrives live. |
| `allowWrites` | Off at first: Daive only reads. On, I may send replies; Claude's ask me first. |
| `url` | Slack's API, unless told otherwise. |

## When it does not work

| What the page says | What to do |
|---|---|
| `The vault is locked: Slack is not read.` | Open the vault. |
| `Accept slack.com for this token in the vault.` | The vault sends a token only to an address I accepted: accept it there. |
| `Not live: add the app-level token.` | Make it in my app's settings, and add it to the vault. |
| `The Slack app may not do this: it needs …` | **Show the new manifest**, paste it in my app's settings, then install the app again. |
| Another Daive shares the connection | Close it, or give each its own Slack app. |
