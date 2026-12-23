import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * The sentences of the GitLab plugin. A merge request is named by its reference (`team/api!42`),
 * passed as a parameter: never by its title (a notification may show on a locked screen).
 */
export const GitLabMessages = defineMessages("gitlab", {
  en: {
    "kind.mergeRequest": "Merge request",
    "kind.mergeRequests": "Merge requests",
    "kind.projects": "Projects",
    "kind.missing": "Daive no longer holds this merge request: open it again by its reference.",
    "field.iid": "Number",
    "field.project": "Project",
    "field.sourceBranch": "Source branch",
    "field.targetBranch": "Target branch",
    "field.defaultBranch": "Default branch",
    "field.author": "Author",
    "field.labels": "Labels",
    "field.draft": "Draft",
    "field.hasConflicts": "In conflict",
    "field.approved": "Approved",
    "field.pipeline": "Pipeline",
    "field.pipelineUrl": "Pipeline link",
    "field.pipelineSha": "Pipeline commit",
    "field.threadsCount": "Unresolved threads",
    "field.updatedAt": "Updated",
    "field.description": "Description",
    "field.threads": "Unresolved threads",
    "field.failedJobs": "Failed jobs",
    "field.title": "Title",
    "field.state": "State",
    "field.reviewers": "Reviewers",
    "field.sha": "Head commit",
    "field.approvals": "Approvals",
    "field.url": "Link",
    "field.reference": "Reference",

    "stage.conflicts": "In conflict",
    "stage.conflicts.rule": "Conflicts with its target branch: it needs a rebase.",
    "stage.conflicts.empty": "None of my merge requests has conflicts.",
    "stage.pipelineFailed": "Pipeline failed",
    "stage.pipelineFailed.rule":
      "Its latest pipeline failed (a canceled or manual pipeline does not count).",
    "stage.pipelineFailed.empty": "No failed pipeline.",
    "stage.threads": "Threads to address",
    "stage.threads.rule": "In review, with at least one unresolved thread.",
    "stage.threads.empty": "No thread waits for me.",
    "stage.ready": "Ready",
    "stage.ready.rule": (p: { label: string }) =>
      `Approved, pipeline passed, no open thread, no conflict, label ${p.label}.`,
    "stage.ready.empty": "No merge request ready to merge.",
    "stage.inProgress": "In progress",
    "stage.inProgress.rule": (p: { label: string }) =>
      `Mine without the ${p.label} label: I am still working on it.`,
    "stage.inProgress.empty": "Nothing in progress.",
    "stage.awaitingReview": "Awaiting review",
    "stage.awaitingReview.rule": (p: { label: string }) =>
      `Label ${p.label}, and no reviewer has opened a thread yet.`,
    "stage.awaitingReview.empty": "No merge request waits for a reviewer.",
    "stage.inReview": "In review",
    "stage.inReview.rule": "A reviewer opened threads, or it still waits for its approval.",
    "stage.inReview.empty": "No merge request in review.",
    "stage.toReview": "To review",
    "stage.toReview.rule": "Other people’s where I am a reviewer, that I have not approved yet.",
    "stage.toReview.empty": "Nothing to review.",
    "stage.reviewing": "Waiting for the author",
    "stage.reviewing.rule": "A thread I opened is not resolved yet.",
    "stage.reviewing.empty": "None of my threads waits for an answer.",
    "stage.approved": "Approved",
    "stage.approved.rule": "Other people’s that I approved, waiting to be merged.",
    "stage.approved.empty": "No approved merge request waiting.",

    "view.mine": "My merge requests",
    "view.toReview": "To review",

    "source.synced": "Synced merge requests",
    "source.opened": "A merge request opened by its reference",

    "event.pipelineFailed": "Pipeline fails",
    "event.pipelinePassed": "Pipeline passes",
    "event.pipelineFinished": "Pipeline finishes",
    "event.ready": "Ready to merge",
    "event.conflicts": "Has conflicts",
    "event.toReview": "To review",
    "event.newThreads": "New threads",
    "event.threadReplied": "Reply in a thread",
    "event.commitsPushed": "New commits",
    "event.approved": "Approved",
    "event.merged": "Merged",
    "event.closed": "Closed",

    "settings.url": "Instance address",
    "settings.url.help": "The address of my GitLab, with no path, e.g. https://gitlab.example.com.",
    "settings.token": "Token",
    "settings.token.help":
      "A personal token with the read_api scope. Writing on GitLab (a review, a comment, a label) needs the api scope instead.",
    "settings.stages": "Stages",
    "settings.readyLabel": "Review label",
    "settings.readyLabel.help": "The label that says a merge request waits for its review.",
    "settings.serviceAccounts": "Service accounts",
    "settings.serviceAccounts.help":
      "How the names of service accounts (review bots) start: their threads do not count as a review.",
    "settings.pollEverySeconds": "Read every",
    "settings.pollEverySeconds.help":
      "How often Daive reads GitLab while one of its pages is shown; less often otherwise.",
    "settings.pollEverySeconds.unit": "seconds",
    "settings.writes": "Writes",
    "settings.allowWrites": "Allow Daive to write on GitLab",
    "settings.allowWrites.help":
      "Off, Daive only reads GitLab. On, an agent may post a review, and my scripts may comment, label or approve: each write waits for my yes, showing what leaves, unless I approved the script with it.",
    "settings.syncQueries": "Merge requests to sync",
    "settings.syncQueries.help":
      "Each one a filter, e.g. project:team/api AND label:backend (me is my account): Daive reads the open merge requests any of them keeps, and my views filter those.",

    "check.readOnly": (p: { user: string }) => `Connected as ${p.user}, with a read-only token.`,
    "check.readOnlyWrites": (p: { user: string }) =>
      `Connected as ${p.user}, with a read-only token: Daive cannot write on GitLab until the token has the api scope.`,
    "check.canWrite": (p: { user: string }) =>
      `Connected as ${p.user}. The token can write: each write waits for my yes, unless I approved the script that makes it.`,
    "check.user": "User",
    "check.version": "Version",
    "check.scopes": "Scopes",
    "check.expires": "Expires",
    "check.instance": "Instance",

    "read.missing": "This merge request does not exist, or the token cannot see it.",

    "workspace.none": (p: { project: string }) => `No workspace follows ${p.project}.`,

    // ——— The operations on a merge request ———
    "operation.read": "Read the merge request",
    "operation.read.output": "The merge request",
    "operation.read.title": "Its title",
    "operation.read.description": "Its description",
    "operation.read.commitTitles": "The titles of its commits",
    "operation.read.threads": "Its threads",
    "operation.read.diffRefs": "The SHAs of its diff",
    "operation.postReview": "Post the review",
    "operation.postReview.comments": "Comments",
    "operation.postReview.posted": "Posted comments",
    "operation.draftReview": "Draft the review",
    "operation.draftReview.comments": "Comments",
    "operation.draftReview.drafted": "Draft comments",

    // ——— Posting a review: the confirm card, and why nothing or part of it left ———
    "review.allow": "Post",
    "review.draftAllow": "Save as drafts",
    "review.fact.count": "Comments to post",
    "review.fact.alreadyPosted": "Posted already, left out",
    "review.invalid": "I cannot post this review as it is.",
    "review.noDiff": "GitLab has not computed the diff yet: no line to comment on.",
    "review.refusedPlace": "GitLab refuses the line of a comment.",
    "review.partly": (p: { posted: number; total: number }, f: Formatters) =>
      f.plural(p.total, {
        one: `${f.number(p.posted)} of 1 comment posted, then posting stopped.`,
        other: `${f.number(p.posted)} of ${f.number(p.total)} comments posted, then posting stopped.`,
      }),
    "review.draftedPartly": (p: { drafted: number; total: number }, f: Formatters) =>
      f.plural(p.total, {
        one: `${f.number(p.drafted)} of 1 draft comment kept, then drafting stopped.`,
        other: `${f.number(p.drafted)} of ${f.number(p.total)} draft comments kept, then drafting stopped.`,
      }),

    // ——— Every write: why it did not leave ———
    "write.off":
      "Daive may not write on GitLab: writes are off in the GitLab settings. Nothing was sent.",
    "write.forbidden":
      "GitLab does not let the token do this: it needs the api scope, and I need the rights on the project.",
    "write.refused": "GitLab refuses the token: nothing was sent.",
    "write.failed": "GitLab answered with an error: nothing was changed.",
    "write.uncertain":
      "GitLab did not say it took the change, but it may have: I check the merge request before trying again.",
    "write.unread": "GitLab could not be read before writing: nothing was sent.",
    "write.limited": "GitLab limits the requests for now: nothing was sent.",
    "write.unanswered":
      "GitLab did not answer: it may have taken the change. I check the merge request before trying again.",

    // ——— The functions of the code I write ———
    "function.fresh": "Read GitLab again",
    "function.fresh.help": "Off, what Daive last read; on, what GitLab says now.",
    "function.getMergeRequest": "Read the merge request",
    "function.listDiscussions": "Read the discussions",
    "function.unresolved": "Open threads only",
    "function.discussions": "Discussions",
    "function.notes": "Notes",
    "function.cut": "Some left out",
    "function.getDiff": "Read the diff",
    "function.getDiff.paths": "Files",
    "function.getDiff.paths.help": "Files or folders, e.g. src/api; every file without any.",
    "function.getDiff.files": "Files changed",
    "function.getDiff.diff": "Diff",
    "function.getDiff.none": "GitLab has no diff for this merge request yet.",
    "function.getPipeline": "Read the pipeline",
    "function.jobs": "Jobs",
    "function.addLabels": "Add labels",
    "function.addLabels.help": "Labels the project or its groups have, named exactly.",
    "function.removeLabels": "Remove labels",
    "function.removeLabels.help": "Labels named exactly.",
    "function.addReviewers": "Add reviewers",
    "function.addReviewers.help": "User names, e.g. alice.",
    "function.postComment": "Comment",
    "function.body": "Text",
    "function.discussion": "Discussion",
    "function.postComment.discussion.help": "The id of a discussion to reply in; none to comment.",
    "function.noteUrl": "Link of the note",
    "function.resolveDiscussion": "Resolve a thread",
    "function.resolved": "Resolved",
    "function.updateDescription": "Change the description",
    "function.findMergeRequest": "Find a merge request",
    "function.project.help": "Its path on GitLab, e.g. team/api.",
    "find.none": (p: { branch: string; project: string }) =>
      `${p.project} has no open merge request from ${p.branch}.`,
    "find.several": (p: { branch: string; project: string }) =>
      `${p.project} has several open merge requests from ${p.branch}: I say into which branch.`,
    "function.getChildPipeline": "Read a child pipeline",
    "function.retryJob": "Run a job again",
    "function.playJob": "Start a manual job",
    "function.job": "Job",
    "function.job.help": "Its name, or its id.",
    "function.jobId": "Job id",
    "function.jobStatus": "Job status",
    "function.jobUrl": "Job link",
    "function.approve": "Approve",
    "function.approve.sha.help":
      "The head commit Daive read, in full or its start: another is refused. Empty, that one.",

    "labels.none": "No label given: nothing was sent.",
    "labels.invalid": (p: { label: string }) => `“${p.label}” cannot be a label: nothing was sent.`,
    "labels.unknown": (p: { label: string }) =>
      `The project has no label “${p.label}”: nothing was sent.`,
    "labels.refused": "GitLab refuses these labels.",
    "labels.fact.add": "Adds",
    "labels.fact.already": "On it already",
    "labels.fact.remove": "Removes",
    "labels.fact.absent": "Not on it",

    "reviewers.none": "No user name given: nothing was sent.",
    "reviewers.invalid": (p: { username: string }) =>
      `“${p.username}” cannot be a user name: nothing was sent.`,
    "reviewers.unknown": (p: { username: string }) =>
      `GitLab knows no user “${p.username}”: nothing was sent.`,
    "reviewers.refused": "GitLab refuses these reviewers.",
    "reviewers.fact.add": "Asks to review",
    "reviewers.fact.already": "Reviewers already",

    "comment.allow": "Post",
    "comment.empty": "The comment has no text: nothing was sent.",
    "comment.refused": "GitLab refuses the comment.",
    "comment.fact.reply": "Replies in the discussion",

    "discussion.notHere": "This discussion is not one of this merge request: nothing was sent.",
    "discussion.notResolvable":
      "This discussion is a comment, not a thread: it cannot be resolved.",
    "discussion.refused": "GitLab refuses to change this thread.",
    "discussion.fact.resolve": "Resolves the thread",
    "discussion.fact.reopen": "Reopens the thread",

    "description.tooLong":
      "The description is longer than Daive holds: I change it on GitLab myself.",
    "description.inHtmlBlock":
      "A line inside an HTML block of the description is new, or holds an @ that could notify someone it did not: nothing was sent.",
    "description.changed":
      "The description changed on GitLab since Daive read it: nothing was sent, so that nobody’s edit is lost.",
    "description.refused": "GitLab refuses the description.",
    "description.changedOutput": "Changed",
    "description.fact.unchanged": "Nothing changes in the description of",
    "description.fact.added": "New or changed lines",
    "description.fact.removed": "Lines removed",

    "job.allow": "Start",
    "job.allowRetry": "Run again",
    "job.noPipeline": "This merge request has no pipeline: nothing was started.",
    "job.pipelineMoved":
      "The head pipeline is not the one Daive read: a push started another. Nothing was started.",
    "job.unreadable": "The token may not read the jobs of this pipeline: nothing was started.",
    "job.unknown": (p: { job: string }) =>
      `The pipeline has no job “${p.job}”: nothing was started.`,
    "job.several": (p: { job: string }) =>
      `Several jobs of the pipeline are named “${p.job}”: nothing was started. I name one by its id.`,
    "job.notManual": (p: { job: string }) =>
      `The job “${p.job}” is not a manual job: nothing was started.`,
    "job.notOver": (p: { job: string }) =>
      `The job “${p.job}” is not over: it cannot run again yet.`,
    "job.notTrigger": (p: { job: string }) => `The job “${p.job}” starts no pipeline.`,
    "job.refused": (p: { job: string }) => `GitLab refuses to start the job “${p.job}”.`,
    "job.fact.job": "Job",
    "job.fact.stage": "Stage",
    "job.fact.pipeline": "Pipeline",

    "approve.allow": "Approve",
    "approve.noSha": "Daive has not read the commit to approve: nothing was approved.",
    "approve.notAllowed":
      "GitLab does not let me approve this merge request: approved already, mine, or not one I approve.",
    "approve.notRead":
      "This is not the head commit Daive read of the merge request: nothing was approved.",
    "approve.moved": "The branch moved since Daive read it: nothing was approved.",
    "approve.fact.commit": "Commit",
    "approve.fact.branch": "Branch",

    "notice.ready": "Merge request ready",
    "notice.ready.help": "One of my merge requests can be merged.",
    "notice.ready.title": (p: { reference: string }) => `${p.reference} is ready to merge`,
    "notice.pipelineFailed": "Pipeline failed",
    "notice.pipelineFailed.help": "The pipeline of one of my merge requests fails.",
    "notice.pipelineFailed.title": (p: { reference: string }) =>
      `The pipeline of ${p.reference} fails`,
    "notice.pipelinePassed": "Pipeline passed",
    "notice.pipelinePassed.help": "The pipeline of one of my merge requests is green again.",
    "notice.pipelinePassed.title": (p: { reference: string }) =>
      `The pipeline of ${p.reference} passes`,
    "notice.conflicts": "Conflicts",
    "notice.conflicts.help": "One of my merge requests conflicts with its target branch.",
    "notice.conflicts.title": (p: { reference: string }) => `${p.reference} has conflicts`,
    "notice.toReview": "To review",
    "notice.toReview.help": "I am asked to review a merge request.",
    "notice.toReview.title": (p: { reference: string }) => `${p.reference} waits for my review`,
    "notice.newThreads": "New threads",
    "notice.newThreads.help": "A reviewer opens threads on one of my merge requests.",
    "notice.newThreads.title": (p: { reference: string; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `A new thread on ${p.reference}`,
        other: `${p.count} new threads on ${p.reference}`,
      }),
    "notice.threadReplied": "Replies in threads",
    "notice.threadReplied.help":
      "Someone replies in a thread of one of my merge requests, or in a thread I opened or wrote in on one I review.",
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
      "New commits are pushed to a merge request I review, or by someone else to one of mine.",
    "notice.commitsPushed.title": (p: { reference: string }) => `New commits on ${p.reference}`,
    "notice.commitsPushed.titleCount": (p: { reference: string; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `A new commit on ${p.reference}`,
        other: `${p.count} new commits on ${p.reference}`,
      }),
    "notice.approved": "Approved",
    "notice.approved.help": "One of my merge requests is approved.",
    "notice.approved.title": (p: { reference: string }) => `${p.reference} is approved`,
    "notice.merged": "Merged",
    "notice.merged.help": "A merge request I followed is merged.",
    "notice.merged.title": (p: { reference: string }) => `${p.reference} is merged`,
    "notice.closed": "Closed",
    "notice.closed.help": "A merge request I followed is closed without being merged.",
    "notice.closed.title": (p: { reference: string }) => `${p.reference} is closed`,

    "nav.mergeRequests": "Merge requests",
    "list.title": "Merge requests",
    "list.select": (p: { reference: string }) => `Select ${p.reference}`,
    "list.subtitle":
      "My open merge requests on GitLab, written by me or assigned to me, and those I review.",
    "list.notConfigured.title": "Connect GitLab",
    "list.notConfigured.body": "It needs the instance address and a token.",
    "list.notConfigured.action": "Open the GitLab settings",
    "list.unreachable": "GitLab is not answering.",
    "list.cut": (p: { query: string; read: number; total: number }, f: Formatters) =>
      `GitLab holds ${f.number(p.total)} open merge requests for ${p.query}: Daive syncs the ${f.number(p.read)} updated last. A narrower query syncs them all.`,
    "list.cutUnknown": (p: { query: string; read: number }, f: Formatters) =>
      `GitLab holds more than ${f.number(p.read)} open merge requests for ${p.query}: Daive syncs the ${f.number(p.read)} updated last. A narrower query syncs them all.`,
    "list.unreachableRead": (p: { last: string }) =>
      `GitLab is not answering: the list is from the last read, ${p.last}.`,
    "list.retry": "Retry",
    "list.loadFailed": "The merge requests could not be read.",
    "list.notRead": "The merge requests could not be read",
    "list.firstRead": "Reading GitLab for the first time.",
    "list.filter.project": "Project",
    "list.filter.author": "Author",
    "list.filter.pipeline": "Pipeline",
    "list.filter.assignee": "Assignee",
    "list.filter.reviewer": "Reviewer",
    "list.filter.labels": "Labels",
    "list.filter.more": "More",
    "list.filter.noOption": "No value in these merge requests.",
    "list.filter.hideDrafts": "Hide drafts",
    "list.filter.mainline": "Default branch",
    "list.filter.mainlineHint": "Only those that go into their project’s default branch",
    "list.notMainline": (p: { target: string }) => `Goes into ${p.target}, not the default branch`,
    "list.sort": "Sort",
    "list.sort.updated": "Recent activity",
    "list.sort.oldest": "Created long ago",
    "list.sort.stale": "Least recent activity",
    "list.sort.created": "Recently created",
    "list.sort.threads": "Most threads",
    "list.sort.title": "Title",
    "list.sort.project": "Project",
    "list.sort.smallest": "Smallest first",
    "list.search": "Title, branch, author or number",
    "list.branches": (p: { source: string; target: string }) => `${p.source} → ${p.target}`,
    "list.openInGitLab": "Open in GitLab",
    "list.threads": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} unresolved thread`,
        other: `${p.count} unresolved threads`,
      }),
    "list.files": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} file`, other: `${p.count} files` }),
    "list.filesMore": (p: { count: number }) => `${p.count}+ files`,
    "list.pipelineLink": (p: { status: string }) => `${p.status}, to see on GitLab`,
    "list.diffStats": (p: { additions: number; deletions: number }) =>
      `${p.additions} lines added, ${p.deletions} deleted`,

    "sync.ok": (p: { when: string }) => `Synced ${p.when}`,
    "sync.reading": "Reading GitLab",
    "sync.failing": (p: { since: string }) => `Unreachable since ${p.since}`,
    "sync.failingShort": "Unreachable",
    "sync.never": "Not synced yet",

    "pipeline.running": "Pipeline running",
    "pipeline.pending": "Pipeline pending",
    "pipeline.success": "Pipeline passed",
    "pipeline.failed": "Pipeline failed",
    "pipeline.canceled": "Pipeline canceled",
    "pipeline.manual": "Manual pipeline",
    "pipeline.none": "No pipeline",

    "next.conflicts": "In conflict with its target branch",
    "next.pipelineFailed": "The pipeline needs a fix",
    "next.threads": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} thread to address`,
        other: `${p.count} threads to address`,
      }),
    "next.ready": "Ready, to merge on GitLab",
    "next.inProgress": (p: { label: string }) => `In progress, without the ${p.label} label`,
    "next.awaitingReview": "Waiting for a reviewer",
    "next.inReview": "Waiting for approval",
    "next.toReview": "To review",
    "next.reviewing": "Waiting for answers to my threads",
    "next.approved": "Approved, waiting to be merged",

    "badge.draft": "Draft",
    "badge.conflict": "In conflict",
    "badge.approved": "Approved",
    "badge.opened": "Open",
    "badge.merged": "Merged",
    "badge.closed": "Closed",

    "open.label": "Reference or link",
    "open.placeholder": "group/project!123 or GitLab link",
    "open.invalid": "This is neither a reference nor a link to a merge request.",
    "open.submit": "Open",

    "palette.group": "Merge requests",
    "palette.open": (p: { reference: string }) => `Open ${p.reference}`,
    "palette.openOnGitLab": "Open on GitLab",
    "palette.refresh": "Refresh from GitLab",

    "page.back": "Merge requests",
    "page.loading": "Reading the merge request",
    "page.notFound.title": "Merge request not found",
    "page.notFound.body": (p: { reference: string }) =>
      `GitLab does not know ${p.reference}, or the token cannot see it.`,
    "page.notFound.action": "See merge requests",
    "page.badRoute.title": "This is not a merge request",
    "page.badRoute.body": "The address holds no merge request reference.",
    "page.failed": (p: { reference: string; reason: string }) =>
      `Cannot open ${p.reference}: ${p.reason}`,
    "page.fromList": "What my list knows of it",
    "page.retry": "Retry",
    "page.tabs": "Merge request tabs",
    "page.tab.overview": "Overview",
    "page.tab.commits": "Commits",
    "page.tab.pipeline": "Pipeline",
    "page.openOnGitLab": "Open on GitLab",
    "page.copyBranch": "Copy the branch",
    "page.description": "Description",
    "page.noDescription": "No description.",
    "page.discussions": "Discussions",
    "page.filter.unresolved": "Unresolved",
    "page.filter.resolved": "Resolved",
    "page.filter.all": "All",
    "page.filter.comments": "Comments",
    "page.filter.activity": "Activity",
    "page.noThreads": "Nothing with this filter.",
    "page.noDiscussions": "No one has written here yet.",
    "page.discussionsCut": "There are more that Daive did not read.",
    "page.descriptionCut": "The description goes on past what Daive keeps.",
    "page.tasks": (p: { done: number; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.done} of ${p.count} task`,
        other: `${p.done} of ${p.count} tasks`,
      }),
    "page.opened": "opened it",
    "page.updatedShort": "updated",
    "page.stageLink": "See its stage in the list",
    "page.unlisted": "Not in my lists",
    "page.unlistedHint": "Neither mine nor to review: I read it here, without following it.",

    "merge.ready": "Ready to merge",
    "merge.readyBody": "Daive never merges by itself: the merge happens on GitLab.",
    "merge.onGitLab": "Merge on GitLab",
    "merge.blocked": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "One thing keeps it from being merged",
        other: `${p.count} things keep it from being merged`,
      }),
    "merge.unknown": "GitLab is still checking whether it can be merged.",
    "merge.refresh": "Refresh",
    "merge.merged": "Merged on GitLab.",
    "merge.closed": "Closed without being merged.",
    "merge.seeOnGitLab": "See on GitLab",
    "merge.seePipeline": "See the pipeline",
    "merge.seeThreads": "See the threads",
    "merge.diverged": (p: { target: string; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.target} moved on by one commit since its branch.`,
        other: `${p.target} moved on by ${p.count} commits since its branch.`,
      }),
    "merge.mergedBy": (p: { name: string }) => `Merged on GitLab by ${p.name}`,
    "merge.rule": (p: { name: string; approved: number; required: number; who: string }) =>
      p.who === ""
        ? `${p.name}: ${p.approved} of ${p.required}`
        : `${p.name}: ${p.approved} of ${p.required} · ${p.who} may approve it`,

    "blocker.draft": "It is a draft: it must first be marked ready on GitLab.",
    "blocker.conflicts": "It is in conflict with its target branch.",
    "blocker.pipelineFailed": "Its pipeline failed.",
    "blocker.pipelineRunning": "Its pipeline has not finished yet.",
    "blocker.pipelineMissing": "It needs a successful pipeline, and has none.",
    "blocker.threads": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "One thread is not resolved.",
        other: `${p.count} threads are not resolved.`,
      }),
    "blocker.approvals": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "It lacks one approval.",
        other: `It lacks ${p.count} approvals.`,
      }),
    "blocker.requestedChanges": (p: { names: string }) => `${p.names} asked for changes.`,
    "blocker.needsRebase": "It must be rebased on its target branch.",
    "blocker.blocked": "It waits for another merge request, not merged yet.",
    "blocker.externalChecks": "External checks have not passed yet.",
    "blocker.commitsStatus": "Its commits do not follow the project’s rules.",
    "blocker.jira": "It lacks a linked issue.",
    "blocker.other": (p: { status: string }) => `GitLab blocks it (${p.status}).`,

    "review.unreviewed": "Not reviewed yet",
    "review.approved": "Approved",
    "review.requested_changes": "Asks for changes",
    "review.review_started": "Reviewing",
    "review.reviewed": "Reviewed",
    "review.unapproved": "Withdrew approval",

    "aside.links": "Linked to",
    "aside.reviewers": "Reviewers",
    "aside.noReviewers": "No reviewer.",
    "aside.approvals": "Approvals",
    "aside.approvedBy": (p: { count: number; required: number }) =>
      `Approved, ${p.count} of ${p.required}`,
    "aside.approvedNoRule": "Approved",
    "aside.approvalsMissing": (p: { count: number; required: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `1 of ${p.required} approvals missing`,
        other: `${p.count} of ${p.required} approvals missing`,
      }),
    "aside.approvedByPeople": "Approved by",
    "aside.assignees": "Assignees",
    "aside.noAssignees": "No one.",
    "aside.details": "Details",
    "aside.milestone": "Milestone",
    "aside.due": "Due",
    "aside.dueIn": (p: { when: string }) => `Due ${p.when}`,
    "aside.created": "Created",
    "aside.updated": "Updated",
    "aside.behind": (p: { target: string }) => `behind ${p.target}`,
    "aside.changes": "Changes",
    "aside.threads": "Threads",
    "aside.threadsResolved": (p: { resolved: number; total: number }) =>
      `${p.resolved}/${p.total} resolved`,
    "aside.messages": "Messages",
    "aside.reactions": "Reactions",
    "aside.upvotes": "Upvotes",
    "aside.downvotes": "Downvotes",
    "aside.tasks": "Tasks",
    "aside.tasksDone": (p: { done: number; count: number }) => `${p.done}/${p.count} done`,
    "aside.onMerge": "On merge",
    "aside.squash": "Squash commits",
    "aside.removeSource": "Delete the source branch",
    "aside.autoMerge": "Auto-merge",
    "aside.head": "Head commit",
    "aside.copySha": "Copy the SHA",
    "aside.mergeError": "The last merge failed:",
    "aside.ruleCount": (p: { approved: number; required: number }) =>
      `${p.approved} of ${p.required}`,
    "aside.ruleEligible": "May approve",
    "aside.workspace": "Workspace",

    "note.unknown": "Someone",
    "note.openOnGitLab": "Open on GitLab",
    "note.onMergeRequest": "On the merge request",
    "note.line": (p: { line: number }) => `line ${p.line}`,
    "note.lineRemoved": (p: { line: number }) => `removed line ${p.line}`,
    "note.edited": "(edited)",
    "note.internal": "internal",
    "note.cut": "The rest is on GitLab.",
    "note.unresolved": "Unresolved",
    "note.resolved": "Resolved",
    "note.resolvedBy": (p: { name: string }) => `Resolved by ${p.name}`,
    "note.outdated": "on an older version",

    "threads.button": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} unresolved thread`,
        other: `${p.count} unresolved threads`,
      }),
    "threads.title": "Unresolved threads",
    "threads.reading": "Reading the threads on GitLab",
    "threads.cannotRead": "The threads could not be read.",
    "threads.none": "No unresolved thread left.",
    "threads.replies": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} reply`, other: `${p.count} replies` }),

    "jobs.button": "Jobs",
    "jobs.title": "Failed jobs",
    "jobs.pipeline": "The pipeline",
    "jobs.reading": "Reading the jobs on GitLab",
    "jobs.failedRead": "The jobs could not be read.",
    "jobs.unreadable":
      "The token cannot read the jobs (it needs read_api): see the pipeline on GitLab.",
    "jobs.none": "No job failed in the latest pipeline.",
    "jobs.truncated": "I see only part of them; the rest is on GitLab.",
    "jobs.mayFail": "may fail",
    "jobs.open": (p: { name: string }) => `Open ${p.name} on GitLab`,

    "job.success": "passed",
    "job.failed": "failed",
    "job.allowedFailure": "failed, allowed",
    "job.running": "running",
    "job.skipped": "skipped",
    "job.other": "other",

    "pipelineTab.failed": "The pipeline could not be read.",
    "pipelineTab.none": "No pipeline for this merge request.",
    "pipelineTab.started": "Started",
    "pipelineTab.took": "took",
    "pipelineTab.passed": (p: { count: number }) => `${p.count} passed`,
    "pipelineTab.failedJobs": (p: { count: number }) => `${p.count} failed`,
    "pipelineTab.allowed": (p: { count: number }) => `${p.count} allowed to fail`,
    "pipelineTab.running": (p: { count: number }) => `${p.count} running`,
    "pipelineTab.skipped": (p: { count: number }) => `${p.count} skipped`,
    "pipelineTab.diagnose": "Failed jobs",
    "pipelineTab.yaml": "Its .gitlab-ci.yml has errors: see GitLab.",

    "commitsTab.failed": "The commits could not be read.",
    "commitsTab.none": "No commit.",
    "commitsTab.undated": "Undated",
    "commitsTab.open": (p: { sha: string }) => `Open ${p.sha} on GitLab`,
    "commitsTab.more": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "One more commit is on GitLab.",
        other: `${p.count} more commits are on GitLab.`,
      }),

    "cue.pipelineFails": (p: { reference: string }) => `The pipeline of ${p.reference} fails.`,
    "cue.pipelinePasses": (p: { reference: string }) =>
      `The pipeline of ${p.reference} is green again.`,
    "cue.pipelineRuns": "A new pipeline starts on the merge request given.",
    "cue.childPipelineEnds":
      "The pipelines the trigger jobs of a merge request started end, green unless told otherwise",
    "cue.approved": "Someone approves the merge request given.",
    "cue.conflicts": (p: { reference: string }) =>
      `${p.reference} now conflicts with its target branch.`,
    "cue.merged": (p: { reference: string }) => `${p.reference} is merged.`,
    "cue.reviewRequested": (p: { reference: string }) =>
      `A colleague opens ${p.reference} and asks me for a review.`,
    "cue.opened": "A colleague opens a merge request and asks nobody for a review.",
    "cue.threadsAdded": (p: { reference: string }) =>
      `A colleague opens two threads on ${p.reference}.`,
    "cue.threadReplied": (p: { reference: string }) =>
      `A colleague replies in a thread of the merge request given, ${p.reference} by default.`,
    "cue.commitsPushed": (p: { reference: string }) =>
      `A colleague pushes commits to the merge request given, ${p.reference} by default.`,
    "cue.gitlabDown": "GitLab stops answering.",
    "cue.gitlabUp": "GitLab answers again.",
    "cue.empty": "Nothing is left to sync: my merge requests and those I review are gone.",
    "cue.many": "Exactly the given number of my merge requests are left to sync.",
    "cue.change": (p: { reference: string }) =>
      `Bob opens a thread on ${p.reference} and gives it the title he wrote.`,

    "filter.field.project": "Project",
    "filter.field.author": "Author",
    "filter.field.reviewer": "Reviewer",
    "filter.field.assignee": "Assignee",
    "filter.field.label": "Label",
    "filter.field.pipeline": "Pipeline",
    "filter.field.stage": "Stage",
    "filter.field.draft": "Draft",
    "filter.field.conflicts": "In conflict",
    "filter.field.approved": "Approved",
    "filter.field.title": "Title",
    "filter.field.branch": "Source branch",
    "filter.field.target": "Target branch",
    "filter.field.mainline": "Into the default branch",
    "filter.field.threads": "Open threads",
    "filter.placeholder.path": "group/project",
    "filter.placeholder.person": "username, or me",
    "filter.placeholder.label": "label name",
    "filter.placeholder.contains": "a word of the title",
    "filter.placeholder.glob": "feat/*",
    "filter.placeholder.number": "0",

    "editor.textHelp":
      "For example label:backend AND (author:bob OR author:alice) AND NOT draft. me is my account.",
    "views.editor.description":
      "A view shows the synced merge requests that pass its filter. It reads nothing more from GitLab.",
    "views.editor.namePlaceholder": "Backend to review",
    "views.editor.empty": "No condition: the view shows every synced merge request.",
    "views.editor.preview": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 synced merge request passes.",
        other: `${f.number(p.count)} synced merge requests pass.`,
      }),
    "views.editor.previewHelp":
      "To see others, add a query to the merge requests to sync, in Settings › Plugins › GitLab.",
    "views.refused.name": "A view needs a name.",
    "views.refused.missing": "This view no longer exists.",
    "views.refused.tooMany": (p: { max: number }) => `${p.max} views at most.`,
    "filters.editor.description":
      "A filter applies to the current view: it keeps only the merge requests that pass its conditions.",
    "filters.editor.namePlaceholder": "Large changes",
    "filters.editor.empty": "No condition: the filter keeps every merge request of the view.",
    "filters.editor.preview": (p: { count: number; total: number }, f: Formatters) =>
      f.plural(p.total, {
        one: `${f.number(p.count)} of 1 merge request of the current view passes.`,
        other: `${f.number(p.count)} of ${f.number(p.total)} merge requests of the current view pass.`,
      }),
    "filters.refused.name": "A filter needs a name.",
    "filters.refused.missing": "This filter no longer exists.",
    "filters.refused.tooMany": (p: { max: number }) => `${p.max} filters at most.`,

    // ——— The list of merge requests (web) ———
    "nav.mergeRequest": "Merge request",
    "views.add": "New view",
    "views.edit": (p: { view: string }) => `Edit the view ${p.view}`,

    // ——— The page of a merge request (web) ———
    "page.refresh": "Read it from GitLab now",
    "page.readAt": "Read",
    "page.refreshFailed": "GitLab could not be read now; the page shows the last read.",
    "jobs.onGitLab": "Daive restarts no job: retry them on GitLab.",
    "threads.shield":
      "What my colleagues wrote, as GitLab gave it. They are answered and resolved on GitLab: Daive writes nothing there.",
    "threads.copy": "Copy the threads",
    "threads.copied": "Copied, quoted as text to examine.",
    "threads.copyFailed": "The browser did not let me copy.",
    "threads.answerOnGitLab": "Answer on GitLab",
  },
})

export default [GitLabMessages]
