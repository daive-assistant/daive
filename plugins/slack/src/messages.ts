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
    "watch.rhythm": "The wait at most cannot be shorter than the wait for quiet.",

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
    "cue.tokenRevoked": "Slack revokes the token of the app: every request is refused.",
    "cue.scopeMissing": "The app loses a scope, groups:read unless another is named.",
    "cue.empty": "I leave every channel.",
    "cue.many": "I am in as many channels as asked, and in no other.",
  },
})

export default [SlackMessages]
