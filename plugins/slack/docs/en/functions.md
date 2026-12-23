# Operations, functions and events

Two reads and one write, for Claude in a session and, as functions, for the code I write.

| Name | Effect | Inputs | Outputs |
|---|---|---|---|
| `read_channel` | read | The channel, by its name (`#incidents`) or its id; `since` (a date; the last 7 days without it), `limit` (200, the most). | `messages`, `left_out` |
| `read_thread` | read | `thread`: its id, `<channel>:<ts>` of its first message. | `channel`, `messages`, `left_out` |
| `post_reply` | write | `thread`, `text` | `url` |

## The reads

They read a closed list, whoever calls them:

- `read_channel`: a channel I follow. The replies of its threads are included.
- `read_thread`: a thread of a channel I follow, one that waits for me, or one I opened by its link.

Anything else is refused, with the same answer whether it exists or not: a channel I do not follow, a direct message, a link. They give 200 messages at most, and about 60,000 characters, the last ones; `read_thread` keeps the first one too. `left_out` says how many are missing, at least.

Each message is `{ thread, at, from, text }`, the oldest first, with `mine`, `for_me`, `app` and `files` (names only) when they hold. What people write is marked as written by others, and as written outside when the channel is shared with another organization.

## The write

`post_reply` replies as me in a thread `read_thread` may read, and nowhere else.

- The setting `allowWrites` must be on. Off, the call is refused before any card, and again when it runs.
- A card shows the exact text, to the letter, who will see it and the thread, and waits for my yes, at every call, whatever the session's mode. A script's stops asking only when its `script.json` declares `slack.post_reply` in its `writes`, in a folder I approved.
- In a session nobody is behind, it is refused before any card. An agent that has `slack.post_reply` among its tools cannot follow a channel.
- It leaves from the account the card named, or not at all: when the token has become someone else's since, nothing is sent.
- The text is made inert: no mention notifies anybody. 4,000 characters at most, and none that does not show.
- It is sent once, never again. When Slack does not answer, the call says so: the thread is to be read before anything else is sent.

## From a script

`daive:slack` has one function per name above, in camelCase:

```ts
import { postReply, readChannel } from "daive:slack"

const { messages } = await readChannel("#incidents", { limit: 50 })
const asked = messages.find((one) => one.for_me)
if (asked !== undefined) {
  // Asks me first, showing exactly what leaves, unless script.json declares it in `writes` and I
  // approved the folder. When I say no, it throws.
  await postReply({ thread: asked.thread, text: "On it." })
}
```

Its `store` reads what Daive keeps of Slack, without asking Slack anything: `channel`, `thread`, `person` and `cursor`. They are references: no row holds a word of a message.

## The targets

| Kind | Which | Its fields |
|---|---|---|
| `slack.channel` | The channels I follow. | `name`; `brief`, the last one; `read_to`, until when it was read. |
| `slack.thread` | The threads Claude may read. | `from`, who asked me something last; `channel`; `state` (`waiting`, `answered`, `quiet`); `replies`; `request`, what to tell Claude to have it read the thread; `url`. |

No field holds what a thread says: a run keeps its inputs in a file, and the words of Slack are in none.

## The events

Recorded in Daive's events, kept 30 days, by references only. An automation of mine can start on any of them.

| Event | When | Data |
|---|---|---|
| `slack.channel.message` | Someone writes in a channel I follow, me included. | `channel`, `thread`, `from`, `mine`, `bot`, `for_me` |
| `slack.thread.mentioned` | Someone mentions me in a channel I am in. | `from`, `private` |
| `slack.thread.replied` | Someone replies in a thread I wrote in. | `from`, `private` |
| `slack.thread.answered` | I write in a thread that waited for me. | `from`, `private` |

Each message gives its event once, even when Slack says it twice. A direct message gives none, nor does what Daive finds the first time it reads. A reply sent from Daive is recorded as Daive's own, and starts no automation.
