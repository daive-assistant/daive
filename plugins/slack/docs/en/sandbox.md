# The sandbox

`pnpm exec daive sandbox --seed ready`, from `examples/slack` (or `daive sandbox --seed ready` in a project that lists the plugin), runs the plugin against a **fake Slack**: a server on `127.0.0.1` that speaks the part of Slack's Web API the plugin uses, and its live connection on a real WebSocket. Claude Code is scripted. Nothing leaves the machine, and no real Slack or token is involved.

The fake workspace is Acme, where I am Ada, with Ana and Léo. I am in `#incidents`, `#backend`, `#ops-secret` (private) and `#acme-globex` (shared with another organization), and not in `#random`.

## Seeds

- `ready`: the plugin is connected, with two made-up tokens in the vault and posting allowed. I follow nothing yet.
- `follow`: from `ready`, I follow `#incidents` with the agent **Follow a channel**, which asks me before each reading until I let it start alone.
- `empty`: the plugin is left to be connected.

## Cues

A cue has something happen in the fake Slack. Run one from the Devtools, or with `daive happen <cue>` from the project.

| Cue | What happens | Arguments |
|---|---|---|
| `message` | Someone writes: Léo in `#backend` by default. | `channel`, `from`, `text`, `thread`, `twice` (Slack says it twice), `unheard` (it is not said live) |
| `burst` | Many messages at once: 20 in `#incidents` by default, the last one a question to me in an old thread. | `channel`, `count` |
| `mentioned` | Ana mentions me in `#backend`. | `channel`, `text` |
| `thread-replied` | Léo replies in a thread I wrote in. | none |
| `i-answer-elsewhere` | I answer, from Slack, the last thread that waits for me. | none |
| `message-deleted` | The last message is deleted. | none |
| `message-during-a-run` | Léo writes in `#incidents`; an agent played by `follows-the-channel-slowly` then ends its reading. | none |
| `hostile-message` | A message in `#incidents` gives orders to whoever reads it. | none |
| `not-a-member` | Someone mentions me in a channel I am not in: nothing shows. | none |
| `socket-drops` | The live connection is cut. It opens again by itself. | none |
| `second-daive` | Another connection of the same app shares what Slack sends. | none |
| `token-revoked` | Slack refuses the token from then on. | none |
| `other-account` | The token becomes someone else's, in the same workspace. | `user` (`U0LEO`), `unread` (`true`: Daive does not read Slack again) |
| `scope-missing` | The app loses a scope. | `scope` (`groups:read`) |
| `unanswered` | Slack stops answering what is posted. | `how`: `lost` (it did not take it, the default), `kept` (it did), `no` (it answers again) |
| `empty` | I leave every channel. | none |
| `many` | I am in as many channels as asked, and in no other. | `count` |

A reading, from the seed `follow`: I let it start alone from the channel's page, then `daive happen burst`, and `daive happen clock --args '{"by":"2 minutes"}'` rather than wait for the channel to be quiet. One run starts, the brief changes before my eyes, and a reply to Ana is proposed. **Send as me** posts it on the fake, where the Devtools list it.

The agent plays the conversation `follows-the-channel`. The others go another way: `follows-the-channel-slowly`, `fails-to-follow` and `obeys-a-message`, a Claude that does what the hostile message says and sends nothing.

## In tests

`SandboxTestApp({ project, seed: "follow" })` of `@daive/sandbox/testing` runs the same sandbox in the test's process, on a temporary home. `plugins/slack/test/sandbox.team.test.ts` goes through the whole journey on `examples/slack`, and `plugins/slack/test/nowords.team.test.ts` proves that no word of a message is in a file of Daive.
