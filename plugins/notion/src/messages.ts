import { defineMessages, type Formatters } from "@daive/sdk/i18n"

const rows = (count: number, f: Formatters): string =>
  f.plural(count, { one: "1 row", other: `${f.number(count)} rows` })

/**
 * The sentences of the Notion plugin. A page is named by its key (`TASK-31`) in whatever leaves its
 * own page or a card: never by its title in a notice, an event or a sentence for Claude.
 */
export const NotionMessages = defineMessages("notion", {
  en: {
    "nav.notion": "Notion",
    "nav.badge": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 page changed since Claude read it",
        other: `${f.number(p.count)} pages changed since Claude read them`,
      }),

    // ——— Connecting ———
    "connect.title": "Connect Notion",
    "connect.description":
      "Daive reads and writes as you, with a personal token kept in your vault.",
    "action.openSettings": "Open settings",
    "settings.token": "Personal token",
    "settings.token.help":
      "Made in Notion's developer portal, at notion.so/developers/tokens. It lasts one year at most, and your workspace may let only its owners make one. Kept in your vault, sent to Notion alone.",
    "settings.pollEverySeconds": "Read every",
    "settings.pollEverySeconds.help":
      "How often Daive asks Notion what changed while a page of Daive is open; less often otherwise.",
    "settings.pollEverySeconds.unit": "seconds",
    "settings.writes": "Writing",
    "settings.allowWrites": "Allow writing to Notion",
    "settings.allowWrites.help":
      "Lets Claude propose changes to the pages you have shown it. Each one still asks you first. Your own notes need only a notes database, not this.",
    "settings.url": "Address of the API",
    "settings.url.help": "Notion's own, unless you were told otherwise.",
    "check.workspace": "Workspace",
    "check.user": "Token of",
    "check.reads": (p: { user: string; workspace: string }) =>
      `Connected to ${p.workspace} as ${p.user}. Writing is off, but for your own notes.`,
    "check.writes": (p: { user: string; workspace: string }) =>
      `Connected to ${p.workspace} as ${p.user}. Claude may propose changes, and asks before each one.`,

    // ——— States ———
    "state.reading": (p: { name: string; count: number }, f: Formatters) =>
      `Reading ${p.name}: ${rows(p.count, f)} so far`,
    "state.readingPage": (p: { name: string }) => `Reading ${p.name}`,
    "state.empty": "No row matches this view in Notion.",
    "state.noMatch": "No row matches this filter.",
    "state.cut": (p: { max: number }, f: Formatters) =>
      `Showing the ${f.number(p.max)} rows edited last. Follow a narrower view to see the rest.`,
    "state.more": (p: { shown: number; total: number }, f: Formatters) =>
      `Showing ${f.number(p.shown)} of ${f.number(p.total)}. Narrow the filter to see the rest.`,
    "state.gone": (p: { name: string }) =>
      `${p.name} cannot be read any more. Can you still open it in Notion?`,
    "state.filterGrew":
      "This view's filter is now more than Daive can carry: it would read more rows than the view shows, so it stopped. Save what you follow again to accept that, or pick another view.",
    "state.propertyGone": (p: { use: "status" | "person" | "due" | "key" }) =>
      `The property used as ${{ status: "status", person: "person", due: "due date", key: "key" }[p.use]} is gone. Pick another.`,
    "state.pickProperty": "Pick another",
    "state.refused": "Notion refused the token. A personal token lasts one year at most.",
    "state.connectionToken": "This is a connection's token. Daive needs your personal token.",
    "state.limited": (p: { inMs: number }, f: Formatters) =>
      `Rate limited · next read in ${f.duration(p.inMs)}`,
    "state.offline": (p: { at: number }, f: Formatters) =>
      `Notion cannot be reached. Showing rows as of ${f.time(p.at)}.`,
    "state.offlinePage": (p: { at: number }, f: Formatters) =>
      `Notion cannot be reached. Showing this page as of ${f.time(p.at)}.`,
    "state.offlineNever": "Notion cannot be reached.",
    "state.neverRead": "Its text was never read here.",
    "state.notFound": "This page does not exist, or you cannot see it.",
    "state.unreadable": "Notion cannot be read.",
    "state.locked": "This page is locked in Notion.",
    "state.openVault": "Open the vault",
    "state.loadFailed": "Notion cannot be shown.",
    "source.followed": "A database I follow",
    "source.opened": "A page I follow or opened",
    "sync.at": (p: { when: string }) => `Synced ${p.when}`,
    "sync.reading": "Reading Notion",
    "sync.never": "Not read yet",
    "sync.failing": "Not read",
    "sync.refresh": "Read Notion again",

    // ——— Following ———
    "follow.title": "Follow",
    "follow.edit": "Change what I follow",
    "follow.edit.one": (p: { name: string }) => `Change how I follow ${p.name}`,
    "follow.address": "Address",
    "follow.description":
      "Paste the address of a Notion database, of one of its views, or of a page.",
    "follow.placeholder": "https://app.notion.com/p/Sprint-board",
    "follow.looking": "Looking in Notion",
    "follow.database": (p: { title: string; view: string }) =>
      p.view === "" ? p.title : `${p.title} · view “${p.view}”`,
    "follow.untitled": "Untitled",
    "follow.rows": (p: { count: number; more: number }, f: Formatters) =>
      p.more === 1 ? `More than ${rows(p.count, f)}` : rows(p.count, f),
    "follow.filter.whole": "its own filter",
    "follow.filter.none": "no filter",
    "follow.filter.part":
      "Daive cannot carry all of this view's filter: it follows more rows than the view shows.",
    "follow.source": "Source",
    "follow.view": "View",
    "follow.view.none": "Every row",
    "follow.name": "Name",
    "follow.status": "Status",
    "follow.person": "Person",
    "follow.due": "Due",
    "follow.key": "Key",
    "follow.none": "None",
    "follow.groups": (p: { todo: number; doing: number; done: number }, f: Formatters) =>
      `To-do ${f.number(p.todo)} · In progress ${f.number(p.doing)} · Complete ${f.number(p.done)}`,
    "follow.show": "Also show",
    "follow.show.add": "Add a property",
    "follow.workspace": "Goes to",
    "follow.workspace.help": "The folder its work runs in",
    "follow.workspace.pick": "I pick it at each start",
    "follow.workspace.missing": (p: { name: string }) => `${p.name}, not on this machine`,
    "follow.notes": "My notes go here",
    "follow.notes.moved": (p: { name: string }) => `My notes go to ${p.name} now`,
    "follow.outside": "People outside my company write here",
    "follow.reads": "Claude may read all of it without asking.",
    "follow.readsPage": "Claude may read this page without asking, but not its sub-pages.",
    "follow.save": "Follow",
    "follow.change": "Save",
    "follow.remove": "Stop following",
    "follow.remove.confirm": "Stop following it?",
    "follow.removed": (p: { name: string }) => `${p.name} is not followed any more`,
    "follow.saved": (p: { name: string }) => `Following ${p.name}`,
    "follow.followIt": "Follow it",
    "follow.notRead": "Not read yet",
    "follow.notRead.help":
      "Daive has not read the properties of this database yet: what I chose is kept.",
    "follow.refused.address": "This is not the address of a Notion page or database.",
    "follow.refused.notFound": "This does not exist in Notion, or you cannot see it.",
    "follow.refused.name": "Give it a name.",
    "follow.refused.missing": "You do not follow this any more.",
    "follow.refused.twice": (p: { name: string }) => `You follow this already: ${p.name}.`,
    "follow.refused.tooMany": (p: { max: number }, f: Formatters) =>
      `Daive reads ${f.number(p.max)} pages one by one at most. Close one first.`,
    "follow.refused.filter":
      "Notion refuses the filter of this view. Pick another view, or the whole database.",
    "follow.refused.property": "This property is not in the database any more. Pick another.",
    cancel: "Cancel",

    // ——— The list ———
    "list.title": "Notion",
    "list.followed": "Followed",
    "list.opened": "Opened today",
    "list.opened.none": "Nothing opened today.",
    "list.none": "You follow nothing yet.",
    "list.none.description":
      "Follow a database, a view or a page: Claude may then read it without asking.",
    "list.noDatabase": "You follow no database.",
    "list.noDatabase.description":
      "Open a page you follow, or follow a database to see its rows here.",
    "list.changedElsewhere": "Changed since Claude read it, not in this list",
    "list.new": "New note",
    "list.follow": "Follow",
    "list.notes": "My notes go here",
    "list.outside": "People outside your company write here",
    "list.close": "Take it back from Claude",
    "list.close.done": "Claude may not read it without asking any more",
    "list.until": (p: { at: number }, f: Formatters) =>
      `Claude may read it until ${f.dateTime(p.at)}`,
    "list.untilDone": "Claude may read it while a session works on it",
    "list.showDone": (p: { count: number }, f: Formatters) => `Show ${f.number(p.count)} complete`,
    "list.unreadable": "The pages cannot be read.",
    "list.missing": "You do not follow this any more.",
    "group.drifted": "Changed since Claude read it",
    "group.doing": "In progress",
    "group.todo": "To-do",
    "group.done": "Complete",
    "group.none": "No status",
    "stage.todo": "To-do",
    "stage.todo.rule": "Its status is in Notion's group To-do.",
    "stage.doing": "In progress",
    "stage.doing.rule": "Its status is in Notion's group In progress.",
    "stage.done": "Complete",
    "stage.done.rule": "Its status is in Notion's group Complete.",
    "filter.label": "Filter",
    "filter.placeholder": "Filter: status:doing AND person:me, or words of a title",
    "filter.clear": "Clear the filter",
    "filter.unreadable": "This filter cannot be read.",
    "filter.field.status": "Status",
    "filter.field.person": "Person",
    "filter.field.property": "Any property",
    "filter.field.title": "Title",
    "filter.field.key": "Key",
    "filter.placeholder.label": "doing",
    "filter.placeholder.person": "me",
    "filter.placeholder.contains": "export",
    "shortcut.group": "Notion",
    "shortcut.filter": "Write the filter",
    "shortcut.tell": "Tell the session",
    "shortcut.open": "Open in Notion",

    // ——— A page ———
    "page.openInNotion": "Open in Notion",
    "page.close": "Close",
    "page.untitled": "Untitled",
    "page.someone": "Someone",
    "page.working": "Working",
    "page.waiting": "Waits for me",
    "page.held": "Held",
    "page.work": "Work here",
    "page.work.none": "Nothing works on it.",
    "page.properties": "Properties",
    "page.comments": "Comments",
    "page.comments.none": "No open comment.",
    "page.comments.count": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 comment", other: `${f.number(p.count)} comments` }),
    "page.empty": "This page has no text.",
    "page.notShown": "Not shown here, open in Notion",
    "page.notShown.count": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 block is not shown here, open in Notion",
        other: `${f.number(p.count)} blocks are not shown here, open in Notion`,
      }),
    "page.truncated": "Notion cut this page: it is too long. Open it there to read the rest.",
    "page.image": "Image, open in Notion",
    "page.mention": (p: { name: string }) => `@${p.name}`,
    "page.readAt": (p: { when: string }) => `Read ${p.when}`,
    "page.shown.followed": "Claude may read it without asking: you follow it.",
    "page.shown.opened": (p: { at: number }, f: Formatters) =>
      `Claude may read it without asking until ${f.dateTime(p.at)}.`,
    "page.shown.working": "Claude may read it without asking while a session works on it.",
    "page.shown.not": "Claude may not read it without asking.",
    "page.shown.again": "Show it to Claude",
    "page.unwatched": (p: { max: number }, f: Formatters) =>
      `Daive watches ${f.number(p.max)} pages at most for a change under a session: this one is not told.`,
    "value.yes": "Yes",
    "value.no": "No",
    "value.empty": "Empty",
    "value.range": (p: { start: string; end: string }) => `${p.start} to ${p.end}`,
    "value.pages": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 page", other: `${f.number(p.count)} pages` }),
    "value.more": (p: { names: string }) => `${p.names} and others`,
    "palette.group": "Notion pages",
    "palette.open": "Open this Notion page",
    "palette.newNote": "New note",
    "palette.follow": "Follow in Notion",
    "palette.openInNotion": "Open in Notion",
    "palette.refresh": "Read Notion again",

    // ——— What Claude may read ———
    "shown.notShown": "Open this page in Daive, or follow it, to show it to Claude.",
    "read.title": "Read a Notion page",
    "read.notShown": "You have not shown this page to Claude. It will read its text and comments.",
    "read.transcript": "And the whole transcript of its meeting.",
    "read.allow": "Let it read",
    "read.deny": "Not this one",
    "read.nobody": "Nobody is here to show this page to Claude.",
    "search.title": "Search all my Notion",
    "search.asks": (p: { words: string }) =>
      `Claude wants to search all your Notion for “${p.words}”.`,
    "search.reads": "It will read the titles of the pages found, not their text.",
    "search.badWords": "Nothing that can be searched was given.",
    "search.allow": "Let it search",
    "search.deny": "Not now",
    "tool.read": "Reads a Notion page",
    "tool.search": "Searches Notion",
    "tool.rows": "Lists the rows of a Notion database",

    // ——— What Claude writes ———
    "write.off": "Writing to Notion is off.",
    "write.allow": "Write it",
    "write.label": "Write to Notion",
    "write.notifies": (p: { names: string }) => `Notifies ${p.names}`,
    "write.madePlain": (p: { names: string; count: number }) =>
      p.count === 1
        ? `Nobody is mentioned: ${p.names} was made plain text.`
        : `Nobody is mentioned: ${p.names} were made plain text.`,
    "write.othersPlain": (p: { names: string; count: number }) =>
      p.count === 1 ? `${p.names} was made plain text.` : `${p.names} were made plain text.`,
    "write.escaped": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 Notion block was made plain text.",
        other: `${f.number(p.count)} Notion blocks were made plain text.`,
      }),
    "write.images": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 image was made a link.",
        other: `${f.number(p.count)} images were made links.`,
      }),
    "write.followers": "People who follow this page may be notified.",
    "write.automations": "The automations of the database still run.",
    "write.locked": "This page is locked in Notion.",
    "write.where": "Where",
    "write.where.end": "At the end",
    "write.where.after": (p: { heading: string }) => `After “${p.heading}”`,
    "write.where.in": (p: { name: string }) => `In ${p.name}`,
    "write.where.under": (p: { name: string }) => `Under ${p.name}`,
    "write.where.thread": "In answer to a comment",
    "write.where.page": "On the page",
    "write.note": "Note",
    "write.removes": "The text is removed.",
    "write.change": (p: { from: string; to: string }) => `${p.from} → ${p.to}`,
    "write.nothing": "Nothing to write.",
    "write.oldMissing": "The text to replace is not in the page any more. Nothing was written.",
    "write.oldTwice": "The text to replace is there more than once. Nothing was written.",
    "write.wakes":
      "This would turn a text of the page into a live mention or image. Nothing was written.",
    "write.headingMissing": (p: { heading: string }) =>
      `The page has no heading “${p.heading}”. Nothing was written.`,
    "write.headingTwice": (p: { heading: string }) =>
      `“${p.heading}” names more than one place of the page. Nothing was written.`,
    "write.threadMissing": "The page has no such open thread. Nothing was written.",
    "write.moved": (p: { property: string }) =>
      `${p.property} changed in Notion meanwhile. Nothing was written.`,
    "write.partialList": (p: { property: string }) =>
      `Notion gave only a part of ${p.property}: Daive does not change it.`,
    "write.readOnlyProperty": (p: { property: string }) => `Daive cannot write ${p.property}.`,
    "write.unknownProperty": (p: { property: string }) =>
      `The database has no property ${p.property}.`,
    "write.unknownOption": (p: { property: string; value: string; options: string }) =>
      `${p.property} has no option ${p.value}. It has: ${p.options}.`,
    "write.unknownPerson": (p: { name: string }) => `Notion knows nobody named ${p.name} here.`,
    "write.namesakes": (p: { name: string }) =>
      `Several people are named ${p.name}: one of them has to be chosen.`,
    "write.badValue": (p: { property: string }) => `This is not a value of ${p.property}.`,
    "write.notMentioned": (p: { name: string }) =>
      `${p.name} is not mentioned: nobody would be notified.`,
    "write.tellsOthers": (p: { names: string }) =>
      `Notion would notify ${p.names} too. Nothing was written.`,
    "write.noTitle": "A page needs a title.",
    "write.cardGone": "Daive no longer has what this card showed. Nothing was written.",
    "write.badPlace": "You do not follow this database, and have not shown this page.",
    "write.noNotes": "Choose where your notes go first.",
    "write.unknown": "Notion did not answer. The change may be there already.",
    "write.limited": "Notion asks to slow down. Nothing was written.",
    "write.refused": "Notion refused the token. Nothing was written.",
    "write.forbidden": "You cannot write there in Notion. Nothing was written.",
    "write.failed": "Notion refused the change. Nothing was written.",
    "write.unread": "Notion could not be read before writing. Nothing was written.",
    "operation.edit": "Edit a Notion page",
    "operation.edit.old": "Text to replace",
    "operation.edit.new": "New text",
    "operation.add": "Add to a Notion page",
    "operation.add.text": "Text",
    "operation.add.after": "After the heading",
    "operation.add.after.help": "The title of a heading of the page. Without it, at the end.",
    "operation.create": "Create a Notion page",
    "operation.create.in": "In",
    "operation.create.in.help":
      "A followed database, by its name in Daive, or a page shown to Claude, by its key or address. Without it, a note.",
    "operation.create.title": "Title",
    "operation.create.properties": "Properties",
    "operation.create.properties.help": "Of a row of a database, but for its title.",
    "operation.create.text": "Text",
    "operation.create.about": "About",
    "operation.create.about.help": "What the page is about, linked at its end.",
    "operation.create.page": "Page",
    "operation.create.address": "Address",
    "operation.create.note": "A note, in my notes database",
    "operation.set": "Set the properties of a Notion page",
    "operation.set.values": "Properties",
    "operation.comment": "Comment on a Notion page",
    "operation.comment.body": "Comment",
    "operation.comment.discussion": "In the thread",
    "operation.comment.discussion.help":
      "The thread to answer. Without it, a new comment on the page.",
    "operation.notify": "People to notify",
    "operation.notify.help":
      "The people whose mention stays, by name. Without any, nobody is notified.",

    // ——— My notes ———
    "note.title": "New note",
    "note.in": (p: { name: string }) => `in ${p.name}`,
    "note.placeholder": "The first line is the title",
    "note.link": (p: { label: string }) => `Link ${p.label}, which I am looking at`,
    "note.link.draft": (p: { label: string }) => `Link ${p.label}`,
    "note.notKept": "The end of my note could not be kept. Open it to try again.",
    "note.kept": "Draft kept",
    "note.save": "Save",
    "note.sending": "Sending to Notion",
    "note.saved": "Note saved in Notion",
    "note.saved.open": "Open it",
    "note.about": (p: { label: string }) => `About ${p.label}`,
    "note.uncertain": "Notion did not answer. The note may be there already.",
    "note.look": "Look in Notion",
    "note.again": "Send again",
    "note.drop": "Delete the draft",
    "note.drop.confirm": "Delete it?",
    "note.drafts": "Drafts",
    "note.drafts.count": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 draft", other: `${f.number(p.count)} drafts` }),
    "note.choose": "Choose where your notes go",
    "note.choose.description": "Follow a Notion database, and tick “My notes go here”.",
    "note.refused.empty": "Write something first.",
    "note.refused.missing": "This draft is gone.",
    "note.refused.sending": "This note is on its way already.",
    "note.refused.unreachable": "Notion cannot be reached. The draft is kept.",
    "note.refused.failed": "Notion did not take the note. The draft is kept.",

    // ——— Changed since Claude read it ———
    "drift.title": "Changed since Claude read it",
    "drift.chip": "Changed since Claude read it",
    "drift.field.text": "Text edited",
    "drift.field.title": "Title changed",
    "drift.field.status": "Status changed",
    "drift.part.text": "text",
    "drift.part.title": "title",
    "drift.part.status": "status",
    "drift.thing": "page",
    "drift.tell": "Tell the session",
    "drift.told": "The sentence is in the session, not sent",
    "drift.unreachable": "The session could not be opened",
    "drift.dismiss": "Dismiss",
    "event.changedUnderWork": "Changed since Claude read it",
    "notice.changedUnderWork": "A page changed since Claude read it",
    "notice.changedUnderWork.help":
      "Someone changed a Notion page while a session that read it is under way.",
    "notice.changedUnderWork.title": (p: { key: string }) =>
      `${p.key} changed in Notion since Claude read it`,

    // ——— The kind ———
    "kind.page": "Notion page",
    "kind.pages": "Notion pages",
    "kind.database": "Database",
    "kind.databases": "Databases",
    "kind.missing": "This page does not exist, or you cannot see it.",
    "kind.unreachable": "Notion cannot be reached.",
    "field.status": "Status",
    "field.person": "Person",
    "field.due": "Due",
    "field.key": "Key",
    "field.database": "Database",
    "field.editedAt": "Edited",
    "field.text": "Text",
    "field.comments": "Comments",

    // ——— The sandbox ———
    "cue.pageEdited": (p: { page: string }) => `Ana edits the text of ${p.page} in Notion.`,
    "cue.statusMoved": (p: { page: string }) => `Ana moves ${p.page} to another status in Notion.`,
    "cue.rowTrashed": (p: { page: string }) => `Ana throws ${p.page} away in Notion.`,
    "cue.propertyRemoved": "Ana removes the property Status of Tasks.",
    "cue.propertyRenamed": "Ana renames the property Status of Tasks to Progress.",
    "cue.unshared": "I can no longer see Tasks in Notion, or the page named.",
    "cue.limited": "Notion asks to wait a minute: rate limited, or overloaded.",
    "cue.unanswered": "Notion saves the next write, but answers that it is unavailable.",
    "cue.down": "Notion cannot be reached.",
    "cue.up": "Notion answers again.",
    "cue.many": "Sprint board gets more rows than Daive keeps, or as many as I say.",
    "cue.empty": "Sprint board has no row any more.",
    "cue.change": (p: { page: string }) =>
      `Ana changes the title and the text of ${p.page}, which a session has read.`,
  },
})

export default [NotionMessages]
