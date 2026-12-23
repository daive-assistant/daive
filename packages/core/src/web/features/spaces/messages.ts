import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** What the Focus mode says, namespace `core.focus`. */
export const SpacesWebMessages = defineMessages("core.focus", {
  en: {
    title: "Focus",
    spaceTitle: "Space",
    // The two modes.
    "mode.switch": (p: { mode: string; other: string }) => `${p.mode} mode: switch to ${p.other}`,
    "mode.build": "Build",
    "mode.focus": "Focus",
    "mode.buildHint": "The whole of Daive: make and change my actions, settings and data",
    "mode.focusHint": "One space per subject: what it holds, what runs on it, and Buddy",
    // The bar.
    spaces: "My spaces",
    allSpaces: "All my spaces",
    newSpace: "New space",
    "tab.waiting": (p: { name: string; count: number }) => `${p.name}, ${p.count} waiting for me`,
    "tab.working": (p: { name: string; count: number }) => `${p.name}, ${p.count} at work`,
    // Every space.
    description:
      "A space gathers one subject: what it holds, what runs on it, and Buddy, the conversation I run it from.",
    emptyTitle: "One space per subject",
    emptyHelp:
      "I pick a project, and its space holds everything about it: its issues, the merge requests linked to them, mine or not, what happens to them as it happens, and Buddy, the one conversation I run it all from. I jump from one space to the other without losing my place.",
    failed: "The spaces could not be read",
    "card.targets": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "Holds 1 thing", other: `Holds ${p.count} things` }),
    "card.runs": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 at work", other: `${p.count} at work` }),
    "card.waiting": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 waits for me", other: `${p.count} wait for me` }),
    "card.quiet": "Nothing under way",
    parked: "Put aside",
    parkedHelp: "They follow nothing until I bring them back.",
    bringBack: "Bring back",
    // One space.
    gone: "This space is no longer there",
    goneHelp: "I removed it, or this link is from another machine.",
    spaceFailed: "This space could not be read",
    menu: "This space",
    edit: "Edit the space",
    park: "Put it aside",
    remove: "Remove the space",
    "remove.title": (p: { name: string }) => `Remove “${p.name}”?`,
    "remove.body":
      "What it follows, its runs and the conversation with Buddy stay where they are. Only the space goes.",
    "remove.confirm": "Remove",
    // The rail.
    rail: "What this space holds",
    buddy: "Buddy",
    everything: "Everything it holds",
    atWork: "At work here",
    atWorkNone: "Nothing runs here yet. I launch from the list, or I ask Buddy.",
    ended: (p: { count: number }) => `Ended · ${p.count}`,
    // The list.
    search: "Reference, title, person",
    "filter.all": "All",
    "filter.nobody": "No one has it",
    filters: "Whose",
    kinds: "What to list",
    together: "Together",
    nobody: "No one has it",
    noStage: "No stage",
    linked: (p: { label: string }) => `Linked to ${p.label}`,
    guessed: "a guess",
    openHere: (p: { label: string }) => `Open ${p.label} here`,
    pick: (p: { label: string }) => `Pick ${p.label}`,
    picked: (p: { count: number }) => `${p.count} picked`,
    works: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 run works on it", other: `${p.count} runs work on it` }),
    boardEmpty: "Nothing here yet",
    boardEmptyHelp:
      "What the space follows shows here as soon as its plugin reads it. I add a project, a repository or one reference.",
    boardNoMatch: "Nothing matches",
    boardNoMatchHelp: "I try other words, or everything.",
    showAll: "Show everything",
    more: (p: { shown: number; total: number }) =>
      `The first ${p.shown} of ${p.total} show. A narrower project shows them all.`,
    // The panes.
    close: "Close this pane",
    openPage: "Open its page in Build",
    openOutside: "Open it at its source",
    showRun: "The run",
    showSession: "The conversation",
    session: (p: { n: number }) => `Conversation ${p.n}`,
    "target.noDetail": "Its plugin draws nothing here: its page has it all.",
    "target.runs": "What runs on it",
    "target.left": "It is no longer in this space",
    // Buddy.
    "buddy.intro": (p: { space: string }) =>
      `I am the one conversation of “${p.space}”. I read what it holds, I launch your workflows and agents on it, and I tell you what waits for you. I ask before each launch, unless you let me start one alone.`,
    "buddy.placeholder": "Ask Buddy: where are we, what next, take this to review",
    "buddy.where": "Where are we?",
    "buddy.next": "What should start now?",
    "buddy.review": "Which merge requests should I look at first?",
    "buddy.fresh": "Start a new conversation",
    "buddy.freshHelp": "The current one stays in Sessions.",
    "buddy.options": "More with Buddy",
    freedom: "What Buddy may do alone",
    "freedom.search": "Find an action",
    "freedom.count": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "Starts 1 alone", other: `Starts ${p.count} alone` }),
    "freedom.none": "Asks each time",
    "freedom.help":
      "What I tick starts without asking me, on what this space holds, as I see it now: an action that changes asks again. Its writes still ask, as for any run.",
    "freedom.changed": "It changed since I ticked it: Buddy asks again.",
    "freedom.again": "Let it as it is now",
    "freedom.perDay": "Alone, in 24 hours",
    "freedom.perDayOf": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 run at most", other: `${p.count} runs at most` }),
    "freedom.awake": "News wakes Buddy",
    "freedom.awakeHelp":
      "What happens here opens a turn of Buddy, which may cost. Off, it reads the news with my next message.",
    "freedom.noActions": "I have no agent, script nor workflow yet: Buddy has nothing to start.",
    // Live.
    live: "Live",
    liveEmpty: "Nothing happened yet",
    liveEmptyHelp: "What moves in this space shows here as it happens.",
    arrived: "Now in this space",
    left: "No longer in this space",
    moved: (p: { stage: string }) => `Moved to “${p.stage}”`,
    away: (p: { count: number; since: number }, f: Formatters) =>
      `${f.plural(p.count, { one: "1 thing", other: `${p.count} things` })} happened since ${f.time(p.since)}`,
    awaySee: "See them",
    dismiss: "Hide",
    // The form.
    "form.newTitle": "New space",
    "form.editTitle": "Edit the space",
    "form.description": "One subject, with everything about it in one place.",
    "form.name": "Name",
    "form.namePlaceholder": "The name of what it follows",
    "form.follows": "What it follows",
    "form.followsHelp":
      "A project brings all its issues, and the merge requests linked to them, whoever wrote them.",
    "form.followsPlaceholder": "Pick a project or a repository",
    "form.followsNone":
      "No plugin of this project offers a group to follow yet: it may still be reading.",
    "form.linked": "Where to look for what is linked",
    "form.linkedHelp":
      "A repository here shows only what is linked to the above: a branch that names an issue is enough.",
    "form.linkedPlaceholder": "Pick a repository",
    "form.reference": "Or one thing alone",
    "form.referenceHelp": "A reference or its address: it is added once I pick it.",
    "form.referencePlaceholder": "A reference",
    "form.referenceNone": "Nothing answers to this reference.",
    "form.add": (p: { label: string }) => `Add ${p.label}`,
    "form.dropped": (p: { label: string }) => `Stop following ${p.label}`,
    "form.workspace": "Where Buddy works",
    "form.workspaceHelp": "It reads the code there. It launches my actions wherever they work.",
    "form.workspaceNone": "Nowhere: it reads no code",
    "form.note": "What it is about",
    "form.noteHelp": "Buddy reads it: the goal, what matters, what to leave alone.",
    "form.notePlaceholder":
      "Ship the exports before the end of the month. Ask before any migration.",
    "form.create": "Create the space",
    "form.save": "Save",
    "form.cancel": "Cancel",
    "form.needsFollow": "I pick at least one thing to follow.",
    "form.needsName": "It needs a name.",
    // The keys.
    keys: "Focus",
    "keys.mode": "Switch between Build and Focus",
    "keys.space": (p: { n: number }) => `Go to space ${p.n}, or hold to look at it`,
    "keys.all": "All my spaces",
    "keys.next": "Go to what waits for me next",
    "keys.buddy": "Show or close Buddy",
    "keys.board": "Show everything the space holds",
    "keys.live": "Show or hide what happens live",
    "keys.session": "New session in this space",
    nothingWaits: "Nothing waits for me",
    "peek.waiting": "Waiting for me",
    "peek.running": "At work",
    "peek.news": "Lately",
    "peek.quiet": "All quiet here",
  },
})
