import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * What the review of a session's changes says, namespace `web.reviews`: the Changes tab, its notes
 * and its bar, and the card of a review in the conversation. The refusals come from the server
 * (`core.reviews`).
 */
export const ReviewsWebMessages = defineMessages("web.reviews", {
  en: {
    title: "Changes",
    againstHead: "Against HEAD",
    againstHeadHint:
      "What changed since the last commit. What Claude committed does not show here yet.",
    allChanges: "All changes",
    sinceLastLook: "Since my last look",
    bases: "Which changes",
    since: (p: { at: number }, f: Formatters) => `since ${f.time(p.at)}`,
    sinceStartHint:
      "Everything that changed in this folder since the session's first message, what Claude committed included.",
    sinceSeenHint: "What changed since you last sent a review or marked the changes as seen.",
    markSeen: "Mark as seen",
    markSeenHint: "What shows now becomes your last look.",
    nothingNew: (p: { at: number }, f: Formatters) =>
      `Nothing new since your last look (${f.time(p.at)})`,
    showAll: "Show all changes",
    baseUnreadable: "Couldn't read where this session started. Showing changes against HEAD.",
    rewritten: "This branch was rewritten or switched since. Commits from elsewhere may show here.",
    otherSessions: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} other session works in this folder. Its changes show here too.`,
        other: `${p.count} other sessions work in this folder. Their changes show here too.`,
      }),
    skipped: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} file left out: too large or too many`,
        other: `${p.count} files left out: too large or too many`,
      }),
    refresh: "Refresh",
    failed: "Couldn't read the changes",
    empty: "No changes yet",
    working: "Claude is still working. These changes may move.",
    commentFile: "Comment on file",
    noteLine: (p: { line: number }) => `Note · line ${p.line}`,
    noteLines: (p: { start: number; end: number }) => `Note · lines ${p.start}–${p.end}`,
    noteRemoved: (p: { start: number; end: number }) =>
      p.start === p.end
        ? `Note · removed line ${p.start}`
        : `Note · removed lines ${p.start}–${p.end}`,
    noteFile: "Note · whole file",
    placeholder: "Leave a note for Claude",
    saveNote: "Save note",
    cancel: "Cancel",
    edit: "Edit",
    delete: "Delete",
    notSaved: "Not saved yet",
    linesChanged: "These lines changed since you wrote this note.",
    linesGone: "These lines are gone. The note keeps the lines you saw.",
    fileNotes: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} note`, other: `${p.count} notes` }),
    generated: "Generated file, folded",
    showDiff: "Show the diff",
    noPatch: "Daive does not show the diff of this file. A note can be on the whole file.",
    noLines: "Nothing changed in its lines.",
    summary: "Overall note (optional)",
    notesOnFiles: (p: { notes: number; files: number }, f: Formatters) =>
      `${f.plural(p.notes, { one: `${p.notes} note`, other: `${p.notes} notes` })} on ${f.plural(p.files, { one: `${p.files} file`, other: `${p.files} files` })}`,
    send: "Send review",
    nothingYet: "Write a note first",
    nextFile: "Next file",
    previousFile: "Previous file",
    unified: "Unified",
    split: "Split",
    copy: "Copy the message",
    queue: "Queue review",
    queueHint: "Claude is working. Your review goes after this turn.",
    discard: "Discard",
    discardConfirm: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `Discard ${p.count} note?`, other: `Discard ${p.count} notes?` }),
    roundLine: (p: { round: number; notes: number; files: number }, f: Formatters) =>
      `Review · round ${p.round} · ${f.plural(p.notes, { one: `${p.notes} note`, other: `${p.notes} notes` })} on ${f.plural(p.files, { one: `${p.files} file`, other: `${p.files} files` })}`,
    /** A review as a line of the turns and of the queue. */
    roundShort: (p: { round: number; notes: number }, f: Formatters) =>
      `Review · round ${p.round} · ${f.plural(p.notes, { one: `${p.notes} note`, other: `${p.notes} notes` })}`,
    queued: "Waits for its turn",
    notDelivered: "Not delivered",
    putBack: "Put the notes back in the draft",
    openInChanges: "Open in Changes",
    sentText: "The message Claude got",
    commentBlock: "Comment on this block",
    noteBlock: "Note on this block",
    blockNotes: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} note on this block`,
        other: `${p.count} notes on this block`,
      }),
    blockGone: "This block is no longer in the plan. The note keeps the block you saw.",
    keepPlanningWith: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `Keep planning with ${p.count} note`,
        other: `Keep planning with ${p.count} notes`,
      }),
    approveAndDrop: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `Approve and drop ${p.count} note?`,
        other: `Approve and drop ${p.count} notes?`,
      }),
    planNotesFailed: "Couldn't read my notes on this plan",
    planChanges: "Changes since my notes",
    planSame: "The plan did not change since my notes.",
    planRound: (p: { round: number }) => `Round ${p.round}`,
    "planVerdict.untouched": "Untouched",
    "planVerdict.changedAround": "Changed around",
    "planVerdict.changed": "Changed",
    "planVerdict.removed": "Removed",
  },
})
