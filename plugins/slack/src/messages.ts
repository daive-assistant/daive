import { defineMessages } from "@daive/sdk/i18n"

/** What the Slack plugin says, namespace `slack`. */
export const SlackMessages = defineMessages("slack", {
  en: {
    title: "Slack",
    "nav.slack": "Slack",
    "error.state": "Whether Slack is connected could not be read",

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

    "event.mentioned": "Someone mentioned me",
    "event.replied": "Someone replied in a thread of mine",
    "event.answered": "I answered a thread that waited for me",

    "cue.message": "Someone writes in a channel I am in: channel, from, text, thread, twice.",
    "cue.burst": "Many messages at once in a channel, 20 in #incidents unless told otherwise.",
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
