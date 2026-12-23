import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** A time of day, with its day when it is not the day of `now`. */
const momentOf = (at: number, now: number, f: Formatters): string =>
  f.date(at, now) === f.date(now, now) ? f.time(at) : `${f.date(at, now)}, ${f.time(at)}`

/** What the Slack plugin says, namespace `slack`. */
export const SlackMessages = defineMessages("slack", {
  en: {
    title: "Slack",
    "nav.slack": "Slack",
    "error.state": "Whether Slack is connected could not be read",
    "error.feed": "What happens in Slack could not be read",

    "show.label": "Which messages",
    "show.all": "All",
    "show.forMe": "For me",
    "show.forMe.hint": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        zero: "No thread waits for me",
        one: "1 thread waits for me",
        other: `${f.number(p.count)} threads wait for me`,
      }),
    "show.followed": "Followed",
    "show.mine": "Mine",

    "feed.label": "Messages",
    "feed.fresh": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 new message", other: `${f.number(p.count)} new messages` }),
    "feed.gap": (p: { from: number; to: number; now: number }, f: Formatters) =>
      `Daive was away from ${momentOf(p.from, p.now, f)} to ${momentOf(p.to, p.now, f)}: only the channels I follow were read again`,
    "feed.empty": "Nothing yet. Messages show here as they arrive.",
    "feed.empty.forMe": "Nobody waits for me.",
    "feed.empty.forMe.help":
      "Someone who mentions me, or replies in a thread I wrote in, shows here until I answer.",
    "feed.empty.followed": "Nothing yet in a channel I follow.",
    "feed.empty.mine": "I wrote nothing since Daive listens.",
    "feed.connect": "See what happens in Slack, as it happens",
    "feed.connect.help": "Daive reads the channels I am in, through a Slack app of my own.",
    "feed.connect.action": "Connect Slack",
    "feed.connection": "Connection",

    "message.me": "Me",
    "message.someone": "Someone",
    "message.when": (p: { at: number; now: number }, f: Formatters) => momentOf(p.at, p.now, f),
    "message.direct": "Direct message",
    "message.left": "A channel I left",
    "message.onlyMe": "Only I see this",
    "message.forMe": "For me",
    "message.reply": "In a thread",
    "message.app": "App",
    "message.edited": "edited",
    "message.private": "Private channel",
    "message.shared": "Shared with another organization",
    "message.noText": "Nothing Daive can show: it is in Slack.",
    "message.asked": "Waits for me: its words are not here, they are in Slack.",
    "message.unfold": "Show the whole message",
    "message.fold": "Show less",
    "message.thread": "What was heard of the thread",
    "message.openInSlack": "Open in Slack",
    "message.file": (p: { name: string }) => `Open ${p.name} in Slack`,

    "message.openThread": "Open the thread",

    "open.action": "Open a thread",
    "open.title": "Open a thread by its link",
    "open.help":
      "Claude may read it from then on: it leaves after 14 days without a message. In Slack, Copy link gives the link of a message.",
    "open.link": "Link of a message",
    "open.placeholder": "https://acme.slack.com/archives/C0ABC123/p1766484000000100",
    "open.submit": "Open",
    "open.cancel": "Cancel",
    "open.notALink": "This is not the link of a message in Slack.",
    "open.direct": "Daive opens no direct message: Claude never reads them.",
    "open.otherSpace": (p: { workspace: string }) =>
      `This link is of another workspace: I am connected to ${p.workspace}.`,

    "thread.title": "Thread",
    "thread.in": (p: { channel: string }) => `Thread in #${p.channel}`,
    "thread.error": "The thread could not be read",
    "thread.unseen": "Slack does not show me this thread: it is gone, or in a channel I am not in.",
    "thread.notReadYet": "Slack did not say yet which channels I am in.",
    "thread.notOpen": "This thread is not open.",
    "thread.notOpen.help":
      "Claude reads the threads of the channels I follow, those that wait for me, and those I open.",
    "thread.closed": "It waits for me no more: Claude reads it again once I open it.",
    "thread.open": "Open it",
    "thread.workOn": "Work on this",
    "thread.leftOut": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 message is not shown: it is in Slack",
        other: `${f.number(p.count)} messages are not shown: they are in Slack`,
      }),
    "thread.waits": (p: { name: string }) => `${p.name} waits for me`,
    "thread.replies": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        zero: "No reply",
        one: "1 reply",
        other: `${f.number(p.count)} replies`,
      }),

    "shortcut.group": "Slack",
    "shortcut.open": "Open the message in Slack",
    "shortcut.openThread": "Open the thread in Slack",
    "shortcut.paste": "Open a thread by its link",
    "shortcut.work": "Work on the thread",

    "shortcut.follow": "Follow a channel",
    "shortcut.dismiss": "Dismiss the reply",
    "shortcut.reply": "Reply in the thread",

    "followed.title": "Channels I follow",
    "followed.none": "None yet: an agent of mine keeps the brief of a channel up to date.",
    "followed.error": "The channels I follow could not be read",
    "followed.updated": (p: { at: number; now: number }, f: Formatters) =>
      `updated ${f.relativeTime(p.at, p.now)}`,
    "followed.noBrief": "no brief yet",
    "followed.replies": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 reply proposed",
        other: `${f.number(p.count)} replies proposed`,
      }),

    "status.Left": "I am not in it any more",
    "status.AgentGone": "Its agent is gone",
    "status.AgentUnfit": "Its agent cannot follow it any more",
    "status.Reading": "Reading",
    "status.ReadingOf": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Reading 1 new message",
        other: `Reading ${f.number(p.count)} new messages`,
      }),
    "status.HeldForMe": "Waits for my go-ahead",
    "status.Held": "Waits in the queue",
    "status.Cut": "Cut",
    "status.Paused": "Paused",
    "status.Skipped": "The last reading did not start",
    "status.Failed": "The last reading failed",
    "status.Gathering": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 message waits",
        other: `${f.number(p.count)} messages wait`,
      }),
    "status.Unread": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 message not read yet",
        other: `${f.number(p.count)} messages not read yet`,
      }),
    "status.UpToDate": "Up to date",

    "page.notFollowed": "I do not follow this channel",
    "page.notFollowed.help": "Its brief and its replies are gone with it, or it never had any.",
    "page.back": "Back to Slack",
    "page.updated": (p: { at: number; now: number }, f: Formatters) =>
      `Updated ${momentOf(p.at, p.now, f)}`,
    "page.read": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 message read", other: `${f.number(p.count)} messages read` }),
    "page.run": "Run",
    "page.pause": "Pause",
    "page.resume": "Resume",
    "page.settings": "Settings",

    "page.brief": "Where it stands",
    "page.brief.none": "No brief yet",
    "page.brief.none.help":
      "Its agent writes one once someone writes in the channel and it is quiet again.",
    "page.changed": "What changed",
    "page.changed.hide": "The brief alone",
    "page.changed.same": "Nothing changed since the brief before.",

    "page.replies": "Proposed replies",
    "page.replies.help": "Nothing leaves by itself: I correct one if I want to, then I send it.",
    "page.replies.none": "No reply is proposed.",
    "reply.to": (p: { name: string }) => `To ${p.name}`,
    "reply.toThread": "In a thread",
    "reply.why": (p: { why: string }) => `“${p.why}”`,
    "reply.seenBy": (p: { channel: string }) => `Seen by everyone in ${p.channel}`,
    "reply.seenOutside": (p: { channel: string }) =>
      `Seen by everyone in ${p.channel}, another organization too`,
    "reply.moved": "The thread moved since.",
    "reply.copy": "Copy the reply",
    "reply.dismiss": "Dismiss",
    "reply.thread": "Open the thread",
    "reply.title": "Reply in the thread",
    /** Who I answer and what they wrote, above the field, for a screen reader. */
    "reply.about": "What I answer",
    "reply.action": "Reply",
    "reply.words": "Reply",
    "reply.app": "Slack shows the name of my app beside it.",
    "reply.send": "Send as me",
    "reply.sent": "Sent",
    "reply.reset": "Back to what Claude wrote",
    "reply.cancel": "Cancel",
    "reply.allow": "Allow it in the settings",

    "page.live": "Live",
    "page.live.none": "Nothing heard in it since Daive listens.",
    "page.live.more": (p: { count: number }) =>
      `The last ${p.count} are here: the older ones are in Slack.`,

    "page.how": "How I follow it",
    "page.agent": "Agent",
    "page.folder": "Folder",
    "page.folderGone": "This folder is no longer a workspace",

    "notice.left": "I am not in this channel any more: Daive hears nothing of it.",
    "notice.agentGone":
      "The agent that reads this channel is gone: nothing is read until I pick another one.",
    "notice.pickAgent": "Pick another agent",
    "notice.skipped": "The last reading did not start: what came is not in the brief.",
    "notice.change": "Change how I follow it",
    "notice.failed": "The last reading failed.",
    "notice.failed.brief": (p: { at: number; now: number }, f: Formatters) =>
      `The brief is the one of ${momentOf(p.at, p.now, f)}.`,
    "notice.cut": "The last reading was cut: nothing more is read until I resume it or stop it.",
    "notice.paused": "Paused: what is written there launches nothing.",
    "notice.forMe": "A reading waits for me.",
    "notice.openRun": "Open the run",
    "notice.ask": "It asks me before each reading.",
    "notice.changed": "What I let start alone changed since: it asks me again before each reading.",
    "notice.shadow": "It only runs as a dry run: its brief is not kept.",
    "notice.letAlone": "Let it start alone",
    "notice.review": "See what changed",

    "follow.title": "Follow a channel",
    "follow.settingsOf": (p: { channel: string }) => `How I follow ${p.channel}`,
    "follow.intro":
      "An agent of mine reads what is written there, keeps a brief up to date and proposes replies.",
    "follow.error": "What a channel can be followed with could not be read",
    "follow.what": "What is followed, and by whom",
    "follow.channel": "Channel",
    "follow.channel.pick": "Pick a channel I am in",
    "follow.channel.none": "I am in no channel Daive can hear.",
    "follow.channel.notReadYet": "Slack did not say yet which channels I am in.",
    "follow.channel.already": "I follow it already",
    "follow.agent": "Agent",
    "follow.agent.pick": "Pick an agent",
    "follow.agent.help":
      "One that works on a Slack channel and gives a summary back. The brief is that summary.",
    "follow.agent.none": "No agent of mine can follow a channel yet.",
    "follow.agent.issues": "It has problems to fix: until they are, nothing is read.",
    "follow.agent.make": "Make one from the template",
    "follow.folder": "Folder",
    "follow.folder.pick": "Pick a folder",
    "follow.folder.help": "What the agent may read to answer.",
    "follow.folder.none": "No workspace of mine fits this agent.",
    "follow.when": "When it is read",
    "follow.perDay": "At most",
    "follow.perDay.unit": "times a day",
    "follow.perDay.help": "Past it, a reading waits for my go-ahead.",
    "follow.where": "What is read, and where it goes",
    "follow.where.read":
      "At each reading, the agent gets what was written in the channel since the last one, and who wrote it. Never a direct message.",
    "follow.where.shared": "This channel is shared with another organization: what they write too.",
    "follow.where.goes":
      "It leaves for Anthropic, as all that Claude reads, and stays in the conversations Claude Code keeps on this machine.",
    "follow.where.stays":
      "The brief and the replies stay in Daive, on this machine. A reply leaves for Slack only when I send it.",
    "follow.alone": "Whether it starts alone",
    "follow.alone.help":
      "Until I say so, each burst of messages waits for my go-ahead before it is read.",
    "follow.submit": "Follow it",
    "follow.save": "Save",
    "follow.see": "See the channel",
    "follow.close": "Close",
    "follow.hint": "A channel, an agent and a folder are enough.",
    "follow.problem.channel": "Pick a channel.",
    "follow.problem.agent": "Pick an agent.",
    "follow.problem.agentGone":
      "This agent is gone, follows no channel any more, or may post replies in Slack: pick another.",
    "follow.problem.workspace": "Pick a folder.",
    "follow.problem.workspaceGone": "This agent does not work in this folder: pick another.",
    "follow.problem.perDay": "Between 1 and 100 times a day.",

    "stop.title": "Stop following",
    "stop.help": "What Daive keeps of the channel goes with it.",
    "stop.action": "Stop following",
    "stop.confirm": (p: { channel: string }) => `Stop following ${p.channel}?`,
    "stop.body":
      "Its brief and its proposed replies are erased, and what waits to be read is dropped. The runs leave later, with the others.",

    "connect.title": "Connect Slack",
    "connect.intro":
      "Daive reads Slack through an app of my own, one per person and per Daive that is open.",
    "connect.connected": (p: { workspace: string; user: string }) =>
      `Connected to ${p.workspace} as ${p.user}.`,

    "app.title": "My Slack app",
    "app.help":
      "What I tick is what the app may ask Slack for. Slack opens with the app filled in: I create it, then install it to my workspace.",
    "app.public": "Public channels I am in",
    "app.publicAlways": "Always: it is what Daive reads.",
    "app.private": "Private channels I am in",
    "app.direct": "Direct messages",
    "app.directHelp": "I see them, Claude never does.",
    "app.post": "Post replies as me",
    "app.postHelp":
      "A reply leaves on my gesture alone, and Slack shows the name of the app beside it.",
    "app.create": "Create my Slack app",
    "app.manifest": "The manifest of the app",
    "app.manifestHelp":
      "For an app I already have: I paste it in the app's settings, under App Manifest, then I install the app again.",

    "tokens.title": "Its two tokens",
    "tokens.help": "They are typed on the vault's own page: no page of Daive ever holds them.",
    "tokens.user": "User OAuth token",
    "tokens.userHelp":
      "Slack gives it under OAuth & Permissions once the app is installed. It starts with xoxp-.",
    "tokens.app": "App-level token",
    "tokens.appHelp":
      "I make it under Basic Information, App-Level Tokens, with the scope connections:write. It starts with xapp-.",
    "tokens.set": "In the vault",
    "tokens.unset": "Not in the vault yet",
    "tokens.closed": "The vault is locked",
    "tokens.waiting": (p: { host: string }) => `${p.host} is not accepted yet`,
    "tokens.problem": "Its bridge does not give it",
    "tokens.add": "Add it to the vault",
    "tokens.change": "Change it",
    "tokens.accept": "Accept the address",
    "tokens.openVault": "Open the vault",

    "test.title": "Check it",
    "test.help": "Asks Slack who I am: nothing is written.",
    "test.noToken": "Slack needs the user OAuth token first.",

    "state.locked": "The vault is locked: Slack is not read.",
    "state.accept": (p: { host: string }) => `Accept ${p.host} for this token in the vault.`,
    "state.notLive": "Not live: add the app-level token.",
    "state.showManifest": "Show the new manifest",
    "scope.missing": (p: { scope: string }) =>
      `The Slack app may not do this: it needs ${p.scope}.`,

    "check.workspace": "Workspace",
    "check.user": "Signed in as",
    "check.scopes": "Scopes",
    "check.missing": "Scopes missing",

    "settings.userToken": "User OAuth token",
    "settings.userToken.help":
      "Of a Slack app of my own, it starts with xoxp-. The page Slack makes the app and says where the token is.",
    "settings.appToken": "App-level token",
    "settings.appToken.help":
      "With the scope connections:write, it starts with xapp-. Without it, nothing arrives live.",
    "settings.writes": "Writing",
    "settings.allowWrites": "Allow posting to Slack",
    "settings.allowWrites.help":
      "Lets me post a reply from Daive, as me. A reply by Claude still asks me each time.",
    "settings.url": "Address of the API",
    "settings.url.help": "Slack's own, unless I was told otherwise.",

    "source.live": "The channels I am in",
    "source.opened": "The threads I opened",

    "channel.socket": "Live connection",
    "channel.lost": "The live connection to Slack was cut.",
    "channel.address": "Slack gave an address that is not one of its own.",

    "event.message": "A message in a channel I follow",
    "event.mentioned": "Someone mentioned me",
    "event.replied": "Someone replied in a thread of mine",
    "event.answered": "I answered a thread that waited for me",

    "told.mentioned": "Someone mentions me",
    "told.mentioned.help":
      "In a channel I am in, never a direct message. Off at first: Slack tells me already.",
    "told.mentioned.title": (p: { channel: string }) => `Someone mentioned me in #${p.channel}`,
    "told.replied": "Someone replies in a thread of mine",
    "told.replied.help": "In a thread I wrote in. Off at first: Slack tells me already.",
    "told.replied.title": (p: { channel: string }) =>
      `Someone replied in a thread of mine in #${p.channel}`,
    "told.proposed": "A reply is proposed",
    "told.proposed.help":
      "In a channel I follow, once the agent that reads it proposes one. Nothing leaves until I send it.",
    "told.proposed.title": (p: { channel: string; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `A reply is proposed in #${p.channel}`,
        other: `${f.number(p.count)} replies are proposed in #${p.channel}`,
      }),

    "kind.channel": "Slack channel",
    "kind.channels": "Slack channels",
    "kind.notFollowed": "I do not follow this channel.",
    "kind.noFolder": "The folder this channel is followed in is no longer a workspace.",
    "kind.thread": "Slack thread",
    "kind.threads": "Slack threads",
    "field.from": "From",
    "field.channel": "Channel",
    "field.state": "State",
    "field.replies": "Replies",
    "field.request": "First message to Claude",
    "state.waiting": "Waits for me",
    "state.waiting.rule": "Someone asked me something, and I wrote nothing there since",
    "state.answered": "Answered",
    "state.answered.rule": "I wrote there after the last one who asked me something",
    "state.quiet": "Nothing asked",
    "state.quiet.rule": "Nobody asks me anything there",
    "field.brief": "Brief",
    "field.readTo": "Read until",

    "watch.unreadable": "The file of this channel cannot be read: it is left as it is.",
    "watch.notWritten": "The file of this channel could not be written.",
    "watch.notMember": "I am not in this channel: Daive cannot follow it.",
    "watch.noAgent": "This agent is gone: pick another one.",
    "watch.agentUnfit":
      "This agent cannot follow a channel: it must work on a Slack channel and give a summary back.",
    "watch.agentReplies":
      "This agent cannot follow a channel: it may post replies in Slack, and it would read what anybody writes. Take slack.post_reply out of its tools.",
    "watch.rhythm": "The wait at most cannot be shorter than the wait for quiet.",

    "write.off": "Daive may not post to Slack.",
    "write.empty": "The reply is empty.",
    "write.tooLong": (p: { max: number }, f: Formatters) =>
      `A reply has ${f.number(p.max)} characters at most.`,
    "write.unseen":
      "The reply holds characters that do not show: nothing was sent. Pasted text may hold some: type it again without them.",
    "write.refused": "Slack did not take the reply: nothing was sent.",
    "write.unknown":
      "Slack did not answer. The reply is not in the thread yet, but it may have left: look in Slack before sending it again.",
    "write.meanwhile":
      "Slack did not answer, but a message of mine is in the thread since, and it reads otherwise: it may be this reply. Look in Slack before sending it again.",
    "write.unread":
      "Slack did not answer, and the thread could not be read again: the reply may have left. Look in Slack before sending it again.",
    "write.otherAccount": (p: { name: string }) =>
      `The Slack token is no longer the one of ${p.name}: nothing was sent.`,
    "write.done":
      "This reply is no longer proposed: I answered, sent it or dismissed it. Nothing more was sent.",
    "write.seenBy": "Seen by everyone in",
    "write.seenOutside": "Seen by everyone, another organization too, in",
    "write.as": "As me, with the name of my app beside it",
    "operation.reply": "Reply in Slack",
    "operation.reply.text": "Reply",
    "operation.reply.url": "Reply in Slack",
    "operation.reply.allow": "Send as me",

    "read.channel": "Read a channel I follow",
    "read.channel.since": "Since",
    "read.channel.sinceHelp": (p: { days: number }) =>
      `What was written after it; the last ${p.days} days without it.`,
    "read.channel.limit": "Messages at most",
    "read.channel.limitRange": (p: { max: number }) => `Between 1 and ${p.max} messages.`,
    "read.messages": "Messages",
    "read.leftOut": "Messages left out",
    "read.thread": "Read a thread",
    "read.thread.thread": "Thread",
    "read.thread.channel": "Channel",
    "read.thread.refused":
      "Claude reads the threads of the channels I follow, those that wait for me, and those I open.",

    "cue.message":
      "Someone writes in a channel I am in: channel, from, text, thread, twice, unheard (Slack does not say it).",
    "cue.burst":
      "Many messages at once in a channel: 20 in #incidents unless told otherwise, the last one a question to me.",
    "cue.messageDuringRun":
      "Someone writes in #incidents while its agent reads it, and the agent then ends.",
    "cue.hostileMessage": "A message in #incidents gives orders to whoever reads it.",
    "cue.mentioned": "Ana mentions me in #backend.",
    "cue.threadReplied": "Léo replies in a thread I wrote in.",
    "cue.iAnswerElsewhere": "I answer from Slack the last thread that waits for me.",
    "cue.messageDeleted": "The last message written is deleted.",
    "cue.notAMember": "Someone writes in a public channel I am not in.",
    "cue.socketDrops": "The live connection is cut, without a word.",
    "cue.secondDaive": "Another connection of the same app opens, and shares what Slack sends.",
    "cue.otherAccount":
      "The token becomes the one of someone else, in the same workspace: Daive reads it again at once, or not yet.",
    "cue.tokenRevoked": "Slack revokes the token of the app: every request is refused.",
    "cue.scopeMissing": "The app loses a scope, groups:read unless another is named.",
    "cue.unanswered":
      "Slack stops answering what is posted: kept (it took it all the same), lost (it did not, the default), or no.",
    "cue.empty": "I leave every channel.",
    "cue.many": "I am in as many channels as asked, and in no other.",
  },
})

export default [SlackMessages]
