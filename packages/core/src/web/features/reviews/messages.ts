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
    moved: "The code moved while you were writing.",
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
    close: "Close",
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
    nextNote: "Next note",
    previousNote: "Previous note",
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
    suggest: "Suggest a change",
    suggestHint: "What replaces the lines. Leave it empty to delete them.",
    noSuggestion: "No suggested change",
    suggested: "Suggested change",
    suggestDelete: "Suggested change: delete these lines",
    again: (p: { round: number; n: number }) => `Again (round ${p.round}, #${p.n})`,
    rounds: "What Claude did with my notes",
    roundHead: (p: { round: number; sent: number }, f: Formatters) =>
      `Round ${p.round} · sent ${f.time(p.sent)}`,
    answeredAt: (p: { at: number }, f: Formatters) => `answered ${f.time(p.at)}`,
    notAnswered: "Claude is on it",
    openOf: (p: { open: number; total: number }) => `${p.open} of ${p.total} open`,
    allSettled: "All settled",
    resolveAllChanged: "Resolve all changed",
    resolve: "Resolve",
    reopen: "Reopen",
    resolved: "Resolved",
    reopened: "Reopened",
    undo: "Undo",
    reopenTitle: (p: { round: number; n: number }) => `Reopen round ${p.round}, #${p.n}`,
    reopenPlaceholder: "Tell Claude what is still missing (its note's words if you write none)",
    reopenSend: "Reopen",
    settleNote: "Resolve or reopen a note",
    "verdict.applied": "Applied as suggested",
    "verdict.changed": "Changed",
    "verdict.changedAround": "Changed around",
    "verdict.untouched": "Untouched",
    "verdict.removed": "Removed",
    "verdict.restored": "Restored",
    "verdict.unread": "Not read",
    "claim.done": "Claude: done",
    "claim.notDone": "Claude: not done",
    "claim.question": "Claude: question",
    claimNone: "Claude said nothing of it",
    "warning.unchangedFile": "Claude says done, but this file has not changed since you sent it.",
    "warning.linesUntouched": "These lines did not change, but the file did.",
    alreadyGone: "These lines were already gone when Claude got the note.",
    noteAt: (p: { n: number; where: string }) => `#${p.n} ${p.where}`,
    whereLine: (p: { path: string; line: number }) => `${p.path}:${p.line}`,
    whereRemoved: (p: { path: string; line: number }) => `${p.path}:${p.line} (removed)`,
    claimWith: (p: { claim: string; words: string }) => `${p.claim} · “${p.words}”`,
    lineRemoved: (p: { line: string }) => `− ${p.line}`,
    lineAdded: (p: { line: string }) => `+ ${p.line}`,
    planNotesFailed: "Couldn't read my notes on this plan",
    planChanges: "Changes since my notes",
    planSame: "The plan did not change since my notes.",
    planRound: (p: { round: number }) => `Round ${p.round}`,
    "planVerdict.untouched": "Untouched",
    "planVerdict.changedAround": "Changed around",
    "planVerdict.changed": "Changed",
    "planVerdict.removed": "Removed",
    runTab: "Review",
    runTabs: "Run or its review",
    runReview: "One review for this run",
    runReviewHint:
      "Each folder's changes once, whichever of the run's sessions made them. Each folder's notes go to the session you choose.",
    folder: "Folder",
    recipient: "Send to",
    recipientHint:
      "The session that gets this folder's notes. The last one the run opened unless you choose.",
    sendAll: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `Send ${p.count} review`, other: `Send ${p.count} reviews` }),
    queueAll: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `Queue ${p.count} review`, other: `Queue ${p.count} reviews` }),
    sentOf: (p: { sent: number; total: number }, f: Formatters) =>
      `Sent ${p.sent} of ${f.plural(p.total, { one: `${p.total} review`, other: `${p.total} reviews` })}. A review not sent says why under its folder.`,
    sentAll: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} review sent`, other: `${p.count} reviews sent` }),
    sendFailed: "Couldn't send this review.",
    noRunSessions: "No session of this run is still open on a folder",
    noRunSessionsHint:
      "A review goes to a session Daive still holds. Open a closed session again from its page to review its changes.",
    leftOut: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} session of this run is closed or has no folder: its changes are not here.`,
        other: `${p.count} sessions of this run are closed or have no folder: their changes are not here.`,
      }),
  },
})
