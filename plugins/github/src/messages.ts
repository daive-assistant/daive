import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** Some names, then how many are left out: `e2e, unit and 2 more`. */
const andMore = ({ names, more }: { names: string; more: number }) =>
  more === 0 ? names : `${names} and ${more} more`

/**
 * The sentences of the GitHub plugin. A pull request or an issue is named by its reference
 * (`acme/api#42`), passed as a parameter: never by its title (a notification may show on a locked
 * screen).
 */
export const GitHubMessages = defineMessages("github", {
  en: {
    "kind.pullRequest": "Pull request",
    "kind.pullRequests": "Pull requests",
    "kind.issue": "Issue",
    "kind.issues": "Issues",
    "kind.repositories": "Repositories",
    "kind.missing": "GitHub does not know it, or the token cannot see it.",
    "field.number": "Number",
    "field.repository": "Repository",
    "field.sourceBranch": "Source branch",
    "field.targetBranch": "Target branch",
    "field.defaultBranch": "Default branch",
    "field.fromFork": "From a fork",
    "field.author": "Author",
    "field.labels": "Labels",
    "field.draft": "Draft",
    "field.hasConflicts": "In conflict",
    "field.approved": "Approved",
    "field.reviewDecision": "Reviews",
    "field.checks": "Checks",
    "field.checksUrl": "Checks link",
    "field.failedChecks": "Failed checks",
    "field.threadsCount": "Unresolved threads",
    "field.threads": "Unresolved threads",
    "field.closes": "Closes",
    "field.updatedAt": "Updated",
    "field.description": "Description",
    "field.comments": "Comments",
    "field.title": "Title",
    "field.state": "State",
    "field.reason": "Closed as",
    "field.type": "Type",
    "field.assignees": "Assignees",
    "field.milestone": "Milestone",
    "field.parent": "Parent",
    "field.blockedBy": "Blocked by",
    "field.reviewers": "Reviewers",
    "field.sha": "Head commit",
    "field.approvals": "Approvals",
    "field.url": "Link",
    "field.reference": "Reference",
    "start.label": "Start",

    "stage.conflicts": "In conflict",
    "stage.conflicts.rule": "Conflicts with its target branch.",
    "stage.conflicts.empty": "None of my pull requests has conflicts.",
    "stage.checksFailed": "Checks failed",
    "stage.checksFailed.rule": "A required check failed, or any check when none is required.",
    "stage.checksFailed.empty": "No failed checks.",
    "stage.changesRequested": "Changes requested",
    "stage.changesRequested.rule": "The latest review of someone asks for changes.",
    "stage.changesRequested.empty": "Nobody asks me for changes.",
    "stage.threads": "Threads to address",
    "stage.threads.rule": "At least one thread opened by someone else is unresolved.",
    "stage.threads.empty": "No thread waits for me.",
    "stage.ready": "Ready",
    "stage.ready.rule": "GitHub lets it be merged, and nothing is awaited.",
    "stage.ready.empty": "No pull request ready to merge.",
    "stage.draft": "Draft",
    "stage.draft.rule": "Mine, still a draft.",
    "stage.draft.empty": "No draft.",
    "stage.awaitingReview": "Awaiting review",
    "stage.awaitingReview.rule": "Nobody has reviewed it yet.",
    "stage.awaitingReview.empty": "No pull request waits for a reviewer.",
    "stage.inReview": "In review",
    "stage.inReview.rule": "Someone reviewed it, and it cannot be merged yet.",
    "stage.inReview.empty": "No pull request in review.",
    "stage.toReview": "To review",
    "stage.toReview.rule": "My review is asked for, or that of a team of mine.",
    "stage.toReview.empty": "No pull request waits for me.",
    "stage.reviewing": "Waiting for the author",
    "stage.reviewing.rule": "I reviewed it, and have not approved it.",
    "stage.reviewing.empty": "None of my reviews waits for an answer.",
    "stage.approved": "Approved",
    "stage.approved.rule": "Other people’s that I approved, waiting to be merged.",
    "stage.approved.empty": "No approved pull request waiting.",

    "issueStage.blocked": "Blocked",
    "issueStage.blocked.rule": "Another open issue blocks it.",
    "issueStage.blocked.empty": "No issue is blocked.",
    "issueStage.todo": "To do",
    "issueStage.todo.rule": "Open, and no open pull request closes it.",
    "issueStage.todo.empty": "No issue to do.",
    "issueStage.inProgress": "In progress",
    "issueStage.inProgress.rule": "An open pull request closes it.",
    "issueStage.inProgress.empty": "No issue in progress.",
    "issueStage.closed": "Closed",

    "view.mine": "My pull requests",
    "view.toReview": "To review",

    "ready.draft": "still a draft",
    "ready.conflicts": (p: { branch: string }) => `conflicts with ${p.branch}`,
    "ready.failed": (p: { names: string; more: number }) => `${andMore(p)} failed`,
    "ready.changes": (p: { names: string; more: number }) => `${andMore(p)} asked for changes`,
    "ready.threads": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 unresolved thread",
        other: `${f.number(p.count)} unresolved threads`,
      }),
    "ready.approvals": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 approval missing",
        other: `${f.number(p.count)} approvals missing`,
      }),
    "ready.awaited": (p: { names: string; more: number }) => `review of ${andMore(p)} awaited`,
    "ready.checks": (p: { names: string; more: number }) => `${andMore(p)} not finished`,
    "ready.behind": (p: { branch: string }) => `behind ${p.branch}`,
    "ready.unknown": "GitHub is still checking",
    "ready.rules": "held back by the rules of its branch",

    "source.synced": "Synced pull requests",
    "source.issues": "Synced issues",
    "source.opened": "Opened by its reference",

    "event.ready": "Ready to merge",
    "event.checksFailed": "Checks fail",
    "event.checksPassed": "Checks pass",
    "event.checksFinished": "Checks finish",
    "event.conflicts": "Has conflicts",
    "event.toReview": "To review",
    "event.newThreads": "New threads",
    "event.threadReplied": "Reply in a thread",
    "event.commitsPushed": "New commits",
    "event.approved": "Approved",
    "event.changesRequested": "Changes requested",
    "event.merged": "Merged",
    "event.closed": "Closed",
    "event.issueAssigned": "Assigned to me",
    "event.issueCommented": "New comments",
    "event.issueClosed": "Closed",
    "event.issueReopened": "Reopened",
    "event.issueChanged": "Changed",

    "settings.url": "Address",
    "settings.url.help":
      "Where my GitHub is, with no path: https://github.com, or the address of my GitHub Enterprise server.",
    "settings.token": "Token",
    "settings.token.help":
      "A classic token with the repo scope reads every check and every organization. A fine-grained one covers a single owner and misses the checks of other apps. The classic one can read and write all my private repositories: the vault keeps it, and sends it to GitHub alone.",
    "settings.pullRequests": "Pull requests",
    "settings.issues": "Issues",
    "settings.writes": "Writes",
    "settings.pollEverySeconds": "Read every",
    "settings.pollEverySeconds.help":
      "How often Daive reads GitHub while one of its pages is shown; less often otherwise.",
    "settings.pollEverySeconds.unit": "seconds",
    "settings.syncQueries": "Pull requests to sync",
    "settings.syncQueries.help":
      "Each one a search as I write it on GitHub (@me is my account): Daive reads the open pull requests any of them finds, and my views filter those.",
    "settings.serviceAccounts": "Service accounts",
    "settings.serviceAccounts.help":
      "How the logins of review bots start: their threads and reviews do not count as a review. An app of GitHub never counts.",
    "settings.issueQueries": "Issues to sync",
    "settings.issueQueries.help":
      "Each one a search as I write it on GitHub: Daive reads the open issues any of them finds.",
    "settings.allowWrites": "Allow Daive to write on GitHub",
    "settings.allowWrites.help":
      "Off, Daive only reads GitHub. On, I can comment on an issue and close it, an agent may post a review or a comment, and my scripts may label or approve: each write of theirs waits for my yes, showing what leaves, unless I approved the script with it.",

    "check.readOnly": (p: { user: string }) => `Connected as ${p.user}, with a read-only token.`,
    "check.readOnlyWrites": (p: { user: string }) =>
      `Connected as ${p.user}, with a read-only token: Daive cannot write on GitHub until the token has the repo scope.`,
    "check.canWrite": (p: { user: string }) =>
      `Connected as ${p.user}. The token can write: each write waits for my yes, unless I approved the script that makes it.`,
    "check.user": "User",
    "check.version": "Version",
    "check.scopes": "Scopes",
    "check.expires": "Expires",
    "check.server": "Server",

    "read.missing": "It does not exist on GitHub, or the token cannot see it.",
    "workspace.none": (p: { repository: string }) => `No workspace follows ${p.repository}.`,

    // ——— The operations of Claude ———
    "operation.readPullRequest": "Read the pull request",
    "operation.readIssue": "Read the issue",
    "operation.read.commitTitles": "The titles of its commits",
    "operation.postReview": "Post the review",
    "operation.draftReview": "Draft the review",
    "operation.postComment": "Post a comment",

    // ——— Posting a review: the confirm card, and why it did not leave ———
    "review.allow": "Post review",
    "review.draftAllow": "Save as my draft",
    "review.summary": "Summary",
    "review.summary.help": "The text of the review itself.",
    "review.comments": "Comments",
    "review.url": "Link of the review",
    "review.fact.verdict": "Verdict",
    "review.fact.count": "Comments on lines",
    "review.fact.commit": "On commit",
    "review.invalid": "This review cannot be posted as it is: nothing was sent.",
    "review.hasDraft":
      "I already have a draft review on this pull request: I submit it or discard it on GitHub first.",
    "review.ownPullRequest": "It is my own pull request: GitHub lets me comment on it only.",
    "review.outsideDiff": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "One comment is on a line the diff does not show: nothing was sent.",
        other: `${f.number(p.count)} comments are on lines the diff does not show: nothing was sent.`,
      }),
    "review.refused": "GitHub refuses the review: nothing of it was kept.",

    // ——— Every write: why it did not leave ———
    "write.off":
      "Daive may not write on GitHub: writes are off in the GitHub settings. Nothing was sent.",
    "write.forbidden":
      "GitHub does not let the token do this: it needs the repo scope, and I need the rights on the repository.",
    "write.refused": "GitHub refuses the token: nothing was sent.",
    "write.failed": "GitHub answered with an error: nothing was changed.",
    "write.uncertain":
      "GitHub did not say it took the change, but it may have: I check there before trying again.",
    "write.unread": "GitHub could not be read before writing: nothing was sent.",
    "write.limited": "GitHub limits the requests for now: nothing was sent.",
    "write.unanswered":
      "GitHub did not answer: it may have taken the change. I check there before trying again.",
    "write.leftOut": (p: { names: string }) =>
      `GitHub did not add ${p.names}: I may lack the right.`,

    // ——— The functions of the code I write ———
    "function.fresh": "Read GitHub again",
    "function.fresh.help": "Off, what Daive last read; on, what GitHub says now.",
    "function.getPullRequest": "Read the pull request",
    "function.getIssue": "Read the issue",
    "function.listThreads": "Read the threads",
    "function.unresolved": "Open threads only",
    "function.threads": "Threads",
    "function.cut": "Some left out",
    "function.getChecks": "Read the checks",
    "function.checks": "Checks",
    "function.total": "How many",
    "function.partial": "Some cannot be read",
    "function.addLabels": "Add labels",
    "function.addLabels.help": "Labels the repository has.",
    "function.removeLabels": "Remove labels",
    "function.removeLabels.help": "Labels by their names.",
    "function.addReviewers": "Ask for a review",
    "function.addReviewers.help": "Logins, e.g. alice, or teams, e.g. acme/backend.",
    "function.awaited": "Reviews awaited",
    "function.addAssignees": "Assign",
    "function.addAssignees.help": "Logins, e.g. alice.",
    "function.body": "Text",
    "function.commentUrl": "Link of the comment",
    "function.thread": "Thread",
    "function.thread.help": "Its id, as the threads read give it.",
    "function.replyToThread": "Reply in a thread",
    "function.resolveThread": "Resolve a thread",
    "function.resolved": "Resolved",
    "function.updateDescription": "Change the description",
    "function.rerunFailedJobs": "Run the failed jobs again",
    "function.approve": "Approve",
    "function.approve.sha.help":
      "The head commit Daive read, in full or its start: another is refused. Empty, that one.",

    "names.none": "No name given: nothing was sent.",
    "names.invalid": (p: { name: string }) =>
      `“${p.name}” cannot be a name on GitHub: nothing was sent.`,
    "names.fact.already": "Already there",
    "labels.unknown": (p: { label: string }) =>
      `The repository has no label “${p.label}”: nothing was sent.`,
    "labels.refused": "GitHub refuses these labels.",
    "labels.fact.add": "Adds",
    "labels.fact.remove": "Removes",
    "labels.fact.absent": "Not on it",

    "reviewers.otherOwner": (p: { team: string; owner: string }) =>
      `“${p.team}” is not a team of ${p.owner}: nothing was sent.`,
    "reviewers.author": (p: { name: string }) =>
      `“${p.name}” wrote the pull request and cannot review it: nothing was sent.`,
    "reviewers.refused": "GitHub refuses these reviewers.",
    "reviewers.fact.add": "Asks to review",
    "assignees.refused": "GitHub refuses these assignees.",
    "assignees.fact.add": "Assigns to",

    "comment.allow": "Post",
    "comment.empty": "The comment has no text: nothing was sent.",
    "comment.tooLong": "The comment is longer than GitHub takes: nothing was sent.",
    "comment.refused": "GitHub refuses the comment.",
    "comment.fact.reply": "Replies to",

    "thread.notHere": "This thread is not one of this pull request: nothing was sent.",
    "thread.notAThread": "This is not a thread of a review: it cannot be answered nor resolved.",
    "thread.refused": "GitHub refuses to resolve this thread.",
    "thread.fact.resolve": "Resolves",
    "thread.fact.already": "Already resolved",

    "description.tooLong":
      "The description is longer than Daive holds: I change it on GitHub myself.",
    "description.inHtmlBlock":
      "A line inside an HTML block of the description is new, or holds an @ that could notify someone it did not: nothing was sent.",
    "description.changed":
      "The description changed on GitHub since Daive read it: nothing was sent, so that nobody’s edit is lost.",
    "description.refused": "GitHub refuses the description.",
    "description.changedOutput": "Changed",
    "description.fact.unchanged": "Nothing changes in the description of",
    "description.fact.added": "New or changed lines",
    "description.fact.removed": "Lines removed",

    "rerun.allow": "Run again",
    "rerun.none": "No job of GitHub Actions failed on the last commit: nothing was started.",
    "rerun.refused": "GitHub refuses to run these jobs again.",
    "rerun.runs": "Runs",
    "rerun.fact.jobs": "Failed jobs",

    "approve.allow": "Approve",
    "approve.notRead":
      "This is not the head commit Daive read of the pull request: nothing was approved.",
    "approve.moved": "The branch moved since Daive read it: nothing was approved.",
    "approve.refused": "GitHub refuses the approval.",
    "approve.fact.branch": "Branch",

    "issue.notAnIssue": "This is a pull request, not an issue: nothing was sent.",
    "issue.refused": "GitHub refuses to change the state of this issue.",

    "notice.ready": "Pull request ready",
    "notice.ready.help": "One of my pull requests can be merged.",
    "notice.ready.title": (p: { reference: string }) => `${p.reference} is ready to merge`,
    "notice.checksFailed": "Checks failed",
    "notice.checksFailed.help": "A check that counts fails on one of my pull requests.",
    "notice.checksFailed.title": (p: { reference: string }) => `The checks of ${p.reference} fail`,
    "notice.checksPassed": "Checks passed",
    "notice.checksPassed.help": "The checks of one of my pull requests pass again.",
    "notice.checksPassed.title": (p: { reference: string }) => `The checks of ${p.reference} pass`,
    "notice.conflicts": "Conflicts",
    "notice.conflicts.help": "One of my pull requests conflicts with its target branch.",
    "notice.conflicts.title": (p: { reference: string }) => `${p.reference} has conflicts`,
    "notice.toReview": "To review",
    "notice.toReview.help": "My review is asked for, or that of a team of mine.",
    "notice.toReview.title": (p: { reference: string }) => `${p.reference} waits for my review`,
    "notice.newThreads": "New threads",
    "notice.newThreads.help": "A reviewer opens threads on one of my pull requests.",
    "notice.newThreads.title": (p: { reference: string; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `A new thread on ${p.reference}`,
        other: `${p.count} new threads on ${p.reference}`,
      }),
    "notice.threadReplied": "Replies in threads",
    "notice.threadReplied.help":
      "Someone replies in a thread of one of my pull requests, or in a thread I opened or wrote in on one I review.",
    "notice.threadReplied.title": (
      p: { reference: string; count: number; threads: number },
      f: Formatters,
    ) =>
      p.threads > 1
        ? `New replies in ${p.threads} threads on ${p.reference}`
        : f.plural(p.count, {
            one: `A new reply in a thread on ${p.reference}`,
            other: `${p.count} new replies in a thread on ${p.reference}`,
          }),
    "notice.commitsPushed": "New commits",
    "notice.commitsPushed.help":
      "New commits are pushed to a pull request I review, or by someone else to one of mine.",
    "notice.commitsPushed.title": (p: { reference: string }) => `New commits on ${p.reference}`,
    "notice.commitsPushed.titleCount": (p: { reference: string; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `A new commit on ${p.reference}`,
        other: `${p.count} new commits on ${p.reference}`,
      }),
    "notice.approved": "Approved",
    "notice.approved.help": "One of my pull requests is approved.",
    "notice.approved.title": (p: { reference: string }) => `${p.reference} is approved`,
    "notice.changesRequested": "Changes requested",
    "notice.changesRequested.help": "A reviewer asks for changes on one of my pull requests.",
    "notice.changesRequested.title": (p: { reference: string }) =>
      `Changes are requested on ${p.reference}`,
    "notice.merged": "Merged",
    "notice.merged.help": "A pull request I followed is merged.",
    "notice.merged.title": (p: { reference: string }) => `${p.reference} is merged`,
    "notice.closed": "Closed",
    "notice.closed.help": "A pull request I followed is closed without being merged.",
    "notice.closed.title": (p: { reference: string }) => `${p.reference} is closed`,
    "notice.issueAssigned": "Issue assigned to me",
    "notice.issueAssigned.help": "An issue is assigned to me.",
    "notice.issueAssigned.title": (p: { reference: string }) => `${p.reference} is assigned to me`,
    "notice.issueCommented": "Comments on an issue",
    "notice.issueCommented.help": "Someone comments on an issue assigned to me.",
    "notice.issueCommented.title": (p: { reference: string; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `A new comment on ${p.reference}`,
        other: `${p.count} new comments on ${p.reference}`,
      }),
    "notice.issueClosed": "Issue closed",
    "notice.issueClosed.help": "An issue assigned to me is closed.",
    "notice.issueClosed.title": (p: { reference: string }) => `${p.reference} is closed`,
    "notice.issueReopened": "Issue reopened",
    "notice.issueReopened.help": "An issue assigned to me is open again.",
    "notice.issueReopened.title": (p: { reference: string }) => `${p.reference} is open again`,

    // ——— The lists ———
    "nav.pullRequests": "Pull requests",
    "nav.issues": "Issues",
    "list.select": (p: { reference: string }) => `Select ${p.reference}`,
    "list.title": "Pull requests",
    "list.subtitle":
      "My open pull requests on GitHub, written by me or assigned to me, and those I review.",
    "list.refresh": "Refresh",
    "list.notConfigured.title": "Connect GitHub",
    "list.notConfigured.body": "Daive needs a token to read my pull requests and my issues.",
    "list.notConfigured.action": "Open the GitHub settings",
    "list.unreachable": "GitHub is not answering.",
    "list.unreachableRead": (p: { last: string }) =>
      `GitHub is not answering: the list is from the last read, ${p.last}.`,
    "list.cut": (p: { query: string; read: number; total: number }, f: Formatters) =>
      `Only the ${f.number(p.read)} most recent of ${f.number(p.total)} are copied for ${p.query}. A narrower search copies them all.`,
    "list.cutUnknown": (p: { query: string; read: number }, f: Formatters) =>
      `Only the ${f.number(p.read)} most recent are copied for ${p.query}. A narrower search copies them all.`,
    "list.loadFailed": "The pull requests could not be read.",
    "list.notRead": "GitHub could not be read",
    "list.notRead.pullRequests": "The pull requests could not be read",
    "list.notRead.issues": "The issues could not be read",
    "list.firstRead": "Reading GitHub for the first time.",
    "list.filter.repository": "Repository",
    "list.filter.author": "Author",
    "list.filter.checks": "Checks",
    "list.filter.assignee": "Assignee",
    "list.filter.reviewer": "Reviewer",
    "list.filter.labels": "Labels",
    "list.filter.more": "More",
    "list.filter.noOption": "No value in these pull requests.",
    "list.filter.hideDrafts": "Hide drafts",
    "list.filter.mainline": "Default branch",
    "list.filter.mainlineHint": "Only those that go into their repository’s default branch",
    "list.notMainline": (p: { target: string }) => `Goes into ${p.target}, not the default branch`,
    "list.sort": "Sort",
    "list.sort.updated": "Recent activity",
    "list.sort.oldest": "Created long ago",
    "list.sort.stale": "Least recent activity",
    "list.sort.created": "Recently created",
    "list.sort.threads": "Most threads",
    "list.sort.title": "Title",
    "list.sort.repository": "Repository",
    "list.sort.smallest": "Smallest first",
    "list.search": "Title, branch, author or number",
    "list.branches": (p: { source: string; target: string }) => `${p.source} → ${p.target}`,
    "list.openInGitHub": "Open on GitHub",
    "list.threads": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 unresolved thread",
        other: `${f.number(p.count)} unresolved threads`,
      }),
    "list.files": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 file", other: `${f.number(p.count)} files` }),
    "list.checksLink": (p: { status: string }) => `${p.status}, to see on GitHub`,
    "list.diffStats": (p: { additions: number; deletions: number }) =>
      `${p.additions} lines added, ${p.deletions} deleted`,
    "issues.subtitle":
      "The open issues my searches bring: those assigned to me unless I say otherwise.",
    "issues.search": "Title, person or number",
    "issues.empty": "No open issue among those I sync.",

    "sync.ok": (p: { when: string }) => `Synced ${p.when}`,
    "sync.reading": "Reading GitHub",
    "sync.failingShort": "Unreachable",
    "sync.never": "Not synced yet",
    "sync.limitNear": (p: { time: string }) =>
      `GitHub’s hourly limit is almost used. Next read at ${p.time}.`,
    "sync.limitSpent": (p: { time: string }) =>
      `GitHub’s hourly limit is used: nothing but my writes leaves before ${p.time}.`,
    "sync.refused": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "One result is not readable with this token: its organization may ask to approve it.",
        other: `${f.number(p.count)} results are not readable with this token: their organization may ask to approve it.`,
      }),

    "open.label": "Reference or link",
    "open.placeholder": "owner/repo#123 or GitHub link",
    "open.invalid": "This is neither a reference nor a link to a pull request or an issue.",
    "open.submit": "Open",

    "palette.open": (p: { reference: string }) => `Open ${p.reference}`,
    "palette.openOnGitHub": "Open on GitHub",
    "palette.refresh": "Refresh from GitHub",

    // ——— What a pull request or an issue says of itself ———
    "ready.missing": (p: { reasons: string }) => `Not ready: ${p.reasons}`,
    "next.ready": "Ready, to merge on GitHub",
    "next.toReview": "To review",
    "next.reviewing": "Waiting for the author",
    "next.approved": "Approved, waiting to be merged",

    "badge.draft": "Draft",
    "badge.fork": "Fork",
    "badge.conflict": "In conflict",
    "badge.approved": "Approved",
    "badge.open": "Open",
    "badge.merged": "Merged",
    "badge.closed": "Closed",
    "fork.readOnly": "From a fork: Daive can read it, not push to it.",

    "reason.completed": "Closed as completed",
    "reason.not_planned": "Closed as not planned",
    "reason.duplicate": "Closed as duplicate",

    "verdict.awaited": "awaited",
    "verdict.commented": "commented",
    "verdict.requested_changes": "asked for changes",
    "verdict.approved": "approved",
    "verdict.dismissed": "dismissed",
    "reviews.none": "Nobody was asked for a review.",

    "checks.running": "Checks running",
    "checks.success": "Checks passed",
    "checks.failed": "Checks failed",
    "checks.none": "No checks",
    "checks.required": "required",
    "checks.optional": "optional",
    "checks.more": (p: { count: number }) => `and ${p.count} more`,
    "checks.partial": "Only GitHub Actions and commit statuses are read with this token.",
    "checks.cut": (p: { read: number; total: number }) => `${p.read} of ${p.total} checks`,
    "checks.open": (p: { name: string }) => `Open ${p.name} on GitHub`,
    "check.success": "Passed",
    "check.failed": "Failed",
    "check.running": "Running",
    "check.pending": "Pending",
    "check.skipped": "Skipped",
    "check.neutral": "Neutral",
    "check.canceled": "Canceled",
    "checksTab.passed": (p: { count: number }) => `${p.count} passed`,
    "checksTab.failed": (p: { count: number }) => `${p.count} failed`,
    "checksTab.optionalFailed": (p: { count: number }) => `${p.count} optional failed`,
    "checksTab.running": (p: { count: number }) => `${p.count} not finished`,
    "checksTab.skipped": (p: { count: number }) => `${p.count} skipped`,
    "checksTab.others": "Other checks",

    // ——— The pages ———
    "pullRequest.back": "Pull requests",
    "pullRequest.notFound": "Pull request not found",
    "pullRequest.badRoute": "This is not a pull request",
    "issue.back": "Issues",
    "issue.notFound": "Issue not found",
    "issue.badRoute": "This is not an issue",
    "page.loading": "Reading GitHub",
    "page.notFound.body": (p: { reference: string }) =>
      `GitHub does not know ${p.reference}, or the token cannot see it.`,
    "page.badRoute.body": "The address holds no reference.",
    "page.failed": (p: { reference: string; reason: string }) =>
      `Cannot open ${p.reference}: ${p.reason}`,
    "page.refresh": "Read it from GitHub now",
    "page.readAt": "Read",
    "page.refreshFailed": "GitHub could not be read now; the page shows the last read.",
    "page.tabs": "Pull request tabs",
    "page.tab.overview": "Overview",
    "page.tab.commits": "Commits",
    "page.tab.checks": "Checks",
    "page.openOnGitHub": "Open on GitHub",
    "page.copyBranch": "Copy the branch",
    "page.noDescription": "No description.",
    "page.descriptionCut": "The description goes on past what Daive keeps.",
    "page.discussions": "Discussions",
    "page.filter.all": "All",
    "page.filter.unresolved": "Unresolved",
    "page.filter.resolved": "Resolved",
    "page.filter.comments": "Comments",
    "page.noThreads": "Nothing with this filter.",
    "page.noDiscussions": "No one has written here yet.",
    "page.discussionsCut": "There are more that Daive did not read.",
    "page.opened": "opened it",
    "page.updatedShort": "updated",

    "merge.ready": "Ready to merge",
    "merge.readyBody": "Daive never merges: the merge happens on GitHub.",
    "merge.auto": "GitHub merges it by itself once nothing is missing.",
    "merge.onGitHub": "Merge on GitHub",
    "merge.seeOnGitHub": "See on GitHub",
    "merge.seeChecks": "See the checks",
    "merge.seeThreads": "See the threads",
    "merge.merged": "Merged on GitHub",
    "merge.mergedBy": (p: { name: string }) => `Merged on GitHub by ${p.name}`,
    "merge.closed": "Closed without being merged",
    "review.waitingDraft": "I have a draft review on it, not submitted yet on GitHub.",

    "aside.links": "Linked to",
    "aside.noAssignees": "No one.",
    "aside.details": "Details",
    "aside.changes": "Changes",
    "aside.copySha": "Copy the SHA",
    "aside.workspace": "Workspace",

    "note.unknown": "Someone",
    "note.openOnGitHub": "Open on GitHub",
    "note.onPullRequest": "On the pull request",
    "note.line": (p: { line: number }) => `line ${p.line}`,
    "note.lineRemoved": (p: { line: number }) => `removed line ${p.line}`,
    "note.edited": "(edited)",
    "note.cut": "The rest is on GitHub.",
    "note.moreReplies": "More replies are on GitHub.",
    "note.unresolved": "Unresolved",
    "note.resolved": "Resolved",
    "note.resolvedBy": (p: { name: string }) => `Resolved by ${p.name}`,
    "note.outdated": "on an older version",

    "threads.counts": (p: { open: number; resolved: number }) =>
      `${p.open} open · ${p.resolved} resolved`,
    "threads.title": "Unresolved threads",
    "threads.reading": "Reading the threads on GitHub",
    "threads.cannotRead": "The threads could not be read.",
    "threads.none": "No unresolved thread left.",
    "threads.shield":
      "What my colleagues wrote, as GitHub gave it. I answer and resolve them on GitHub.",
    "threads.copy": "Copy the threads",
    "threads.copied": "Copied, quoted as text to examine.",
    "threads.copyFailed": "The browser did not let me copy.",
    "threads.answerOnGitHub": "Answer on GitHub",

    "commitsTab.failed": "The commits could not be read.",
    "commitsTab.none": "No commit.",
    "commitsTab.undated": "Undated",
    "commitsTab.open": (p: { sha: string }) => `Open ${p.sha} on GitHub`,
    "commitsTab.more": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "One more commit is on GitHub.",
        other: `${f.number(p.count)} more commits are on GitHub.`,
      }),

    "issue.waitsFor": (p: { names: string }) => `Waits for ${p.names}`,
    "issue.comments": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 comment", other: `${f.number(p.count)} comments` }),
    "issue.earlier": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "One earlier comment is on GitHub.",
        other: `${f.number(p.count)} earlier comments are on GitHub.`,
      }),
    "issue.commentsNotRead": "The comments could not be read now.",
    "issue.closedBy": "Closed by",
    "issue.subIssues": "Sub-issues",
    "issue.subIssuesDone": (p: { done: number; all: number }) => `${p.done} of ${p.all} done`,
    "issue.close": "Close",
    "issue.close.completed": "Close as completed",
    "issue.close.not_planned": "Close as not planned",
    "issue.close.duplicate": "Close as duplicate",
    "issue.reopen": "Reopen",
    "issue.readOnly": "Daive only reads GitHub: writes are off.",
    "comment.placeholder": "Write a comment",
    "comment.leaves": "It leaves as I typed it, in my name.",
    "comment.post": "Comment",

    // ——— The sandbox’s cues ———
    "cue.checksFail": (p: { reference: string }) => `A required check of ${p.reference} fails.`,
    "cue.checksPass": (p: { reference: string }) => `The checks of ${p.reference} pass.`,
    "cue.checksRun": (p: { reference: string }) => `The checks of ${p.reference} start again.`,
    "cue.optionalCheckFails": (p: { reference: string }) =>
      `An optional check of ${p.reference} fails: it holds nothing back.`,
    "cue.conflicts": (p: { reference: string }) =>
      `${p.reference} now conflicts with its target branch.`,
    "cue.approved": (p: { reference: string }) => `Someone approves ${p.reference}.`,
    "cue.changesRequested": (p: { reference: string }) => `Bob asks for changes on ${p.reference}.`,
    "cue.reviewRequested": (p: { reference: string }) =>
      `A colleague opens ${p.reference} and asks me for a review.`,
    "cue.threadsAdded": (p: { reference: string }) =>
      `A colleague opens two threads on ${p.reference}.`,
    "cue.threadReplied": (p: { reference: string }) =>
      `A colleague replies in a thread of ${p.reference}.`,
    "cue.commitsPushed": (p: { reference: string }) =>
      `A colleague pushes commits to ${p.reference}.`,
    "cue.merged": (p: { reference: string }) => `${p.reference} is merged.`,
    "cue.issueAssigned": (p: { reference: string }) =>
      `A colleague opens the issue ${p.reference} and assigns it to me.`,
    "cue.issueClosed": (p: { reference: string }) => `Someone closes the issue ${p.reference}.`,
    "cue.limitNear": "GitHub’s hourly limit is almost used.",
    "cue.limitHit": "GitHub refuses every read: the hourly limit is used.",
    "cue.githubDown": "GitHub stops answering.",
    "cue.githubUp": "GitHub answers again, its limit whole.",
    "cue.empty":
      "Nothing is left to sync: my pull requests, those I review and my issues are gone.",
    "cue.many": "Exactly the given number of my pull requests are left to sync.",
    "cue.change": (p: { reference: string }) =>
      `Bob opens a thread on ${p.reference} and gives it the title he wrote.`,

    // ——— The views and the filters I make ———
    "filter.field.repo": "Repository",
    "filter.field.author": "Author",
    "filter.field.reviewer": "Reviewer",
    "filter.field.assignee": "Assignee",
    "filter.field.label": "Label",
    "filter.field.checks": "Checks",
    "filter.field.stage": "Stage",
    "filter.field.draft": "Draft",
    "filter.field.conflicts": "In conflict",
    "filter.field.approved": "Approved",
    "filter.field.title": "Title",
    "filter.field.branch": "Source branch",
    "filter.field.target": "Target branch",
    "filter.field.mainline": "Into the default branch",
    "filter.field.threads": "Open threads",
    "filter.placeholder.path": "owner/repo",
    "filter.placeholder.person": "login, or me",
    "filter.placeholder.label": "label name",
    "filter.placeholder.contains": "a word of the title",
    "filter.placeholder.glob": "feat/*",
    "filter.placeholder.number": "0",

    "editor.textHelp":
      "For example label:backend AND (author:bob OR author:alice) AND NOT draft. me is my account.",
    "views.editor.description":
      "A view shows the synced pull requests that pass its filter. It reads nothing more from GitHub.",
    "views.editor.namePlaceholder": "Backend to review",
    "views.editor.empty": "No condition: the view shows every synced pull request.",
    "views.editor.preview": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 synced pull request passes.",
        other: `${f.number(p.count)} synced pull requests pass.`,
      }),
    "views.editor.previewHelp":
      "To see others, add a search to the pull requests to sync, in Settings › Plugins › GitHub.",
    "views.refused.name": "A view needs a name.",
    "views.refused.missing": "This view no longer exists.",
    "views.refused.tooMany": (p: { max: number }) => `${p.max} views at most.`,
    "filters.editor.description":
      "A filter applies to the current view: it keeps only the pull requests that pass its conditions.",
    "filters.editor.namePlaceholder": "Large changes",
    "filters.editor.empty": "No condition: the filter keeps every pull request of the view.",
    "filters.editor.preview": (p: { count: number; total: number }, f: Formatters) =>
      f.plural(p.total, {
        one: `${f.number(p.count)} of 1 pull request of the current view passes.`,
        other: `${f.number(p.count)} of ${f.number(p.total)} pull requests of the current view pass.`,
      }),
    "filters.refused.name": "A filter needs a name.",
    "filters.refused.missing": "This filter no longer exists.",
    "filters.refused.tooMany": (p: { max: number }) => `${p.max} filters at most.`,

    "views.add": "New view",
    "views.edit": (p: { view: string }) => `Edit the view ${p.view}`,
  },
})

export default [GitHubMessages]
