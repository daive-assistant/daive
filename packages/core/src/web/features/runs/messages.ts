import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** `n` as an English ordinal: 1st, 2nd, 3rd, 4th, 11th, 22nd. */
const ordinalOf = (n: number): string => {
  const tens = n % 100
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : n % 10 === 1
        ? "st"
        : n % 10 === 2
          ? "nd"
          : n % 10 === 3
            ? "rd"
            : "th"
  return `${n}${suffix}`
}

/**
 * What the runs pages and the run widgets say, namespace `web.runs`. The words of a status and of
 * a verdict are the server's (`core.run`).
 */
export const RunsWebMessages = defineMessages("web.runs", {
  en: {
    title: "Runs",
    description: "What I launched on my targets: actions, running or ended.",
    emptyTitle: "No runs",
    emptyDescription: "A run starts when I launch an action on a target.",
    emptyTab: "No runs here.",
    seeWorkspaces: "See workspaces",
    loadFailed: "The runs could not be read.",
    runLoadFailed: "This run could not be read.",
    run: "Run",
    review: "Review of a run",
    runTabs: "Run or its review",
    "pageTab.run": "Run",
    "pageTab.review": "Review",
    "tab.all": "All",
    "tab.waiting": "Waiting for me",
    "tab.running": "Running",
    "tab.ended": "Ended",
    "tab.failed": "Failed",
    "tab.interrupted": "Interrupted",
    onlyAction: "Only the runs of",
    everyRun: "Show every run",
    sessionsHidden: (p: { n: number }, f: Formatters) =>
      f.plural(p.n, {
        one: "1 plain session hidden",
        other: `${f.number(p.n)} plain sessions hidden`,
      }),
    showSessions: "Show them",
    "limitReached.turns": "Turn limit reached",
    "limitReached.cost": "Cost limit reached",
    "limitReached.duration": "Duration limit reached",
    "limitReached.steps": "Step limit reached",
    "limitHint.turns": "Claude stopped at the number of turns allowed.",
    "limitHint.cost": "The run stopped at the cost allowed.",
    "limitHint.duration": "The run stopped at the duration allowed.",
    "limitHint.steps": "The run stopped at the number of steps allowed.",
    readOutside: "Read outside text",
    readOutsideHint:
      "An input or a tool of this run came from people outside. Every write to the outside asks for my consent, unless the action as I approved it declares it.",
    dryRun: "Dry run",
    dryRunHint:
      "Held what it would have written through Daive: nothing of that was sent. What it did otherwise was real.",
    runForReal: "Run for real",
    "dryRun.held": (p: { n: number }, f: Formatters) =>
      `Daive held ${f.plural(p.n, { one: "1 write", other: `${f.number(p.n)} writes` })}. Nothing was sent through Daive.`,
    "dryRun.notHeldTitle": "What is not held?",
    "dryRun.heldBody":
      "Every write through Daive, and everything Claude Code asks permission for. Daive says no and keeps it here.",
    "dryRun.heldLabel": "Held:",
    "dryRun.notHeldLabel": "Not held:",
    "dryRun.notHeldBody":
      "What a script's own code does (its commands, files and network calls are real), and what Claude Code does without asking.",
    "dryRun.differentLabel": "Different from a real run:",
    "dryRun.differentBody":
      "this session read none of my Claude Code settings (no CLAUDE.md, hooks or MCP servers), and could not edit files or run the commands it asked for.",
    "dryRun.wouldHave": "Would have",
    "dryRun.empty": "It would have written nothing.",
    "dryRun.error": "Could not read what this dry run held.",
    "dryRun.retry": "Retry",
    "dryRun.loading": "Reading what this dry run held",
    "dryRun.dropped": (p: { n: number }, f: Formatters) =>
      `${f.number(p.n)} more ${p.n === 1 ? "was" : "were"} held and not kept.`,
    "dryRun.claudeAsked": "Claude Code asked · Daive said no",
    "dryRun.runCommand": "Run a command",
    "dryRun.useTool": (p: { tool: string }) => `Use ${p.tool}`,
    "dryRun.inputCut": "Cut: the request was longer.",
    "dryRun.step": (p: { step: string }) => `Step ${p.step}`,
    notFoundTitle: "Run not found",
    notFoundDescription: "Daive keeps no run with this ID.",
    backToRuns: "See runs",
    stop: "Stop",
    stopTitle: "Stop this run?",
    stopBody: "The work under way stops. Open sessions stay, and nothing already done is undone.",
    stopAbandonBody: "What runs for the abandon stops at once.",
    stopped: "Run stopped.",
    resume: "Resume",
    resumed: "Run resumed.",
    again: "Run again",
    dismiss: "Remove from Waiting for me",
    dismissed: "Removed from Waiting for me.",
    pause: "Pause",
    pausedToast: "Run paused.",
    pausedBody: "Nothing runs until I resume it.",
    abandon: "Abandon",
    abandonTitle: "Abandon the run?",
    abandonBody:
      "What runs stops first, then Daive launches what its action plans on abandon. It cannot resume.",
    abandonBodyPlain: "What runs stops, and nothing else is launched. It cannot resume.",
    abandonAsked: "Abandon asked.",
    abandoningTitle: "Abandoning",
    abandoningBody: "What its action plans on abandon runs, then it stops.",
    interruptedTitle: "A restart of Daive cut this run.",
    interruptedBody: "Nothing resumed by itself.",
    failedTitle: "This run failed.",
    queuedNote: "Queued: it starts in its turn.",
    "queue.label": "The queue",
    "queue.working": "Working",
    "queue.taken": (p: { n: number; of: number }, f: Formatters) =>
      `${f.number(p.n)} of ${f.number(p.of)}`,
    "queue.approval": "Needs my go-ahead",
    "queue.upNext": "Up next",
    "queue.doneAround": (p: { at: number }, f: Formatters) => `done ≈ ${f.time(p.at)}`,
    "queue.around": (p: { at: number }, f: Formatters) => `≈ ${f.time(p.at)}`,
    "queue.endsAround": "Ends around",
    "queue.startsAround": "Starts around",
    "queue.noIdea": "no idea yet",
    "queue.starting": "Starting",
    "queue.steps": (p: { done: number; total: number; waiting: number }, f: Formatters) =>
      p.waiting === 0
        ? `${f.number(p.done)} of ${f.plural(p.total, { one: "1 step", other: `${f.number(p.total)} steps` })} done`
        : `${f.number(p.done)} of ${f.plural(p.total, { one: "1 step", other: `${f.number(p.total)} steps` })} done · ${f.number(p.waiting)} waiting`,
    "queue.empty": "Up next is empty: a new run starts at once.",
    /** A batch folded into one line of Up next: `targets` is "12 merge requests". */
    "queue.batch": (
      p: { action: string; targets: string; done: number; working: number; waiting: number },
      f: Formatters,
    ) =>
      `${p.action} · ${p.targets} · ${f.number(p.done)} done, ${f.number(p.working)} working, ${f.number(p.waiting)} waiting`,
    /** How many targets a batch has, by the plural of their kind (`kind`, lower case), if known. */
    "queue.batchTargets": (p: { n: number; kind: string }, f: Formatters) =>
      p.kind === ""
        ? f.plural(p.n, { one: "1 target", other: `${f.number(p.n)} targets` })
        : `${f.number(p.n)} ${p.kind}`,
    "queue.batchName": (p: { name: string; n: number }, f: Formatters) =>
      `${p.name}, a batch of ${f.number(p.n)}`,
    "queue.batchWhy": (p: { n: number }, f: Formatters) =>
      `${f.number(p.n)} of this batch wait here, in their order. Moving the line moves them all.`,
    "queue.loadFailed": "I can't read the queue.",
    "queue.paused": "The queue is paused. What is working goes on; nothing new starts.",
    "queue.alonePaused": "Automations are paused. What I launch still starts.",
    "queue.aloneHeld": (p: { at: number }, f: Formatters) =>
      `Automatic work is held until ${f.time(p.at)}. What I launch still starts.`,
    "queue.notReady": "Starting the plugins. The queue goes on in a moment.",
    "queue.approve": "Approve",
    "approval.start": "Start it",
    "approval.label": (p: { action: string }) => `Go-ahead for ${p.action}`,
    "approval.on": (p: { targets: string }) => `On ${p.targets}`,
    "approval.folder": (p: { folder: string }) => `Writes in ${p.folder}`,
    "approval.noFolder": "It changes no file",
    "queue.approveAll": "Approve all",
    "queue.approved": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, {
        one: "Approved: it takes its turn.",
        other: `${f.number(p.n)} runs approved.`,
      }),
    "queue.changedAgain": "What would run changed again: read it once more.",
    "queue.remove": "Remove",
    "queue.removed": "Removed from the queue.",
    "queue.retry": "Retry",
    "queue.retried": "It tries again in its turn.",
    "queue.notBefore": "Not before",
    "queue.notBeforeTitle": (p: { name: string }) => `Start ${p.name} not before`,
    "queue.notBeforeHelp": "It keeps its turn and starts no sooner than this moment.",
    "queue.notBeforeInvalid": "Pick a moment to come.",
    "queue.notBeforeCancel": "Cancel",
    "queue.notBeforeSave": "Save",
    "queue.notBeforeSet": "It starts no sooner than then.",
    "queue.changes": "What changed",
    "queue.shift": (p: { from: number; to: number }, f: Formatters) =>
      `${f.time(p.from)} → ≈ ${f.time(p.to)}`,
    "queue.sooner": "sooner",
    "queue.later": "later",
    "queue.announce": (p: { at: number }, f: Formatters) => `starts around ${f.time(p.at)}`,
    "queue.standstillFolder": (p: { action: string; at: number }, f: Formatters) =>
      `Moving it changes nothing: “${p.action}” writes in its folder until ≈ ${f.time(p.at)}.`,
    "queue.standstillFolderUnknown": (p: { action: string }) =>
      `Moving it changes nothing: “${p.action}” writes in its folder.`,
    "queue.standstillTarget": (p: { action: string; at: number }, f: Formatters) =>
      `Moving it changes nothing: “${p.action}” works on its target until ≈ ${f.time(p.at)}.`,
    "queue.standstillTargetUnknown": (p: { action: string }) =>
      `Moving it changes nothing: “${p.action}” works on its target.`,
    "queue.standstill": "Moving it changes nothing.",
    "queue.notMoved": "Not moved: Daive did not answer.",
    "queue.offline": "Connection lost. Trying again.",
    "queue.actions": (p: { name: string }) => `What to do with ${p.name}`,
    "queue.startNow": "Start now",
    "queue.moveTop": "Move to top",
    "queue.movedTop": "Moved to the top of Up next.",
    "queue.startNowHere": "This run waits for my go-ahead: approve it instead.",
    "queue.startNowMissing": "The plugin of this action is not here.",
    "queue.started": "Started now.",
    "queue.startAnywayTitle": "Start it now anyway?",
    "queue.startAnyway": "Start anyway",
    "queue.undo": "Undo",
    "queue.pause": "Pause",
    "queue.pausedButton": "Paused",
    "queue.pauseEverything": "Everything",
    "queue.pauseAlone": "Only what starts alone",
    "queue.resume": "Resume",
    "queue.pauseFailed": "The pause was not saved.",
    "queue.atOnce": (p: { n: number }, f: Formatters) => `${f.number(p.n)} at once`,
    "queue.atOnceField": "Runs at once",
    "queue.atOnceHelp": "How many runs work at the same time. The others wait up next.",
    "queue.atOnceInvalid": (p: { min: number; max: number }, f: Formatters) =>
      `A whole number from ${f.number(p.min)} to ${f.number(p.max)}.`,
    "queue.atOnceSave": "Save",
    "queue.atOnceFailed": "The number of runs at once was not saved.",
    "queue.shortcutGroup": "Runs",
    "queue.shortcutPause": "Pause or resume the queue",
    "reason.approval": "Waits for my go-ahead.",
    "reason.kindMissing": "The plugin of this action is not here.",
    "reason.reloading": (p: { plugin: string }) =>
      `The ${p.plugin} plugin is being reloaded. It goes on once it is back.`,
    "reason.paused": "The queue is paused.",
    "reason.alonePaused": "Automations are paused.",
    "reason.aloneHeld": (p: { at: number }, f: Formatters) =>
      `Automatic work is held until ${f.time(p.at)}.`,
    "reason.unreachable": (p: { target: string }) => `${p.target} did not answer three times.`,
    "reason.unreachableIts": "Its target did not answer three times.",
    "reason.later": (p: { at: number }, f: Formatters) => `Not before ${f.time(p.at)}.`,
    "reason.tryAgain": (p: { at: number }, f: Formatters) =>
      `Its target did not answer. Trying again at ${f.time(p.at)}.`,
    "reason.quota": (p: { at: number }, f: Formatters) =>
      `Claude's limit is reached. It starts again at ${f.time(p.at)}.`,
    "reason.quotaYieldSession": (p: { percent: number; at: number }, f: Formatters) =>
      `Leaves room for my work: session window at ${f.percent(p.percent / 100)}. Until ${f.time(p.at)}.`,
    "reason.quotaYieldWeek": (p: { percent: number; at: number }, f: Formatters) =>
      `Leaves room for my work: week window at ${f.percent(p.percent / 100)}. Until ${f.time(p.at)}.`,
    "reason.target": (p: { action: string; target: string }) =>
      `“${p.action}” already works on ${p.target}`,
    "reason.targetIts": (p: { action: string }) => `“${p.action}” already works on its target`,
    "reason.targetAnother": "Another run already works on its target",
    "reason.folder": (p: { action: string; folder: string }) =>
      `“${p.action}” writes in ${p.folder}`,
    "reason.folderCut": (p: { action: string; folder: string }) =>
      `“${p.action}” was cut in ${p.folder}: resume or stop it first.`,
    "reason.folderAnother": (p: { folder: string }) => `Another run writes in ${p.folder}`,
    "reason.slot": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, {
        one: "The one place is taken",
        other: `All ${f.number(p.n)} places are taken`,
      }),
    "reason.slotAlone": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, {
        one: "1 automation is working, as many as allowed.",
        other: `${f.number(p.n)} automations are working, as many as allowed.`,
      }),
    "cut.title": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, {
        one: "1 run was cut by the restart. Nothing starts in its folder.",
        other: `${f.number(p.n)} runs were cut by the restart. Nothing starts in their folders.`,
      }),
    "cut.resume": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "Resume it", other: `Resume these ${f.number(p.n)}` }),
    "cut.resumed": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "Run resumed.", other: `${f.number(p.n)} runs resumed.` }),
    "hold.inLine": (p: { position: number }) => `${ordinalOf(p.position)} in line.`,
    "hold.inLineAround": (p: { position: number; at: number }, f: Formatters) =>
      `${ordinalOf(p.position)} in line, starts around ${f.time(p.at)}.`,
    "hold.approval": "It waits for my go-ahead.",
    "hold.soon": "It starts in a moment.",
    "pill.upNext": (p: { n: number }, f: Formatters) => `${f.number(p.n)} up next`,
    "pill.paused": (p: { n: number }, f: Formatters) => `Queue paused · ${f.number(p.n)}`,
    "pill.label": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, {
        one: "1 run up next: see the queue",
        other: `${f.number(p.n)} runs up next: see the queue`,
      }),
    waitingTitle: "This run waits for me.",
    waitingNotForMeTitle: "This run waits, without asking anything of me.",
    waitingSession: "A session waits for my answer.",
    waitingUntil: "Expected to go on by itself",
    /** A linked session waits for Claude's usage limit to reset: `time`, already formatted. */
    waitingLimit: (p: { time: string }) => `Waiting · Claude's limit until ${p.time}`,
    waitingChild: "Open the step",
    childLoading: "Reading the step",
    childLoadFailed: "This step could not be read.",
    openSession: "Open the session",
    page: "It opens in a page of Daive.",
    openPage: "Open",
    conversation: "Conversation",
    recent: "Recent runs",
    steps: "Steps",
    stepName: (p: { step: string }) => `Step ${p.step}`,
    "step.created": "Created",
    "step.started": "Started",
    "step.ended": "Ended",
    inputs: "Inputs",
    outputs: "Outputs",
    "output.title": "Output",
    "output.copy": "Copy the output",
    "output.export": "Export",
    "output.exportJson": "JSON (.json)",
    "output.exportMarkdown": "Markdown (.md)",
    "output.showJson": "JSON",
    "output.showJsonHint": "See the raw data",
    "source.typed": "Typed",
    "source.target": "From the target",
    "source.workspace": "From the workspace",
    "source.value": "Fixed value",
    "source.default": "Default",
    "source.none": "Empty",
    untrusted: "Quoted as untrusted",
    targets: "Targets",
    produced: "Produced",
    cost: "Cost",
    exit: "Process ended",
    exitCode: (p: { code: number }) => `code ${p.code}`,
    exitSignal: (p: { signal: string }) => `stopped by ${p.signal}`,
    turns: (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "1 turn", other: `${f.number(p.n)} turns` }),
    activityRunning: "Running",
    activityWaiting: "Waiting for me",
    activityWorking: (p: { n: number }, f: Formatters) =>
      f.plural(p.n, {
        one: "1 session working",
        other: `${f.number(p.n)} sessions working`,
      }),
    activityPermission: "Waiting for my approval",
    activityQuestion: "Waiting for my answer",
    activityPlan: "Waiting for my review of a plan",
    activityConfirm: "Waiting for my yes",
    activityGoAhead: "Waiting for my go-ahead",
    activityHeld: "Held in the queue",
    ranHere: "What ran here",
    ranHereEmpty: "Nothing ran here yet.",
    guess: "guessed",
    guessHint: "Same branch: a guess, not a certain link.",
    noWorkspace: "No workspace",
    moreTargets: (p: { n: number }) => `+ ${p.n}`,
    "launchedBy.Me": "launched by me",
    "launchedBy.Run": "launched by another run",
    "launchedBy.Trigger": "launched by a plugin",
    "launchedBy.Rule": "launched by an automation",
    "launchedBy.Session": "launched from a session",
    "answers.me": "I started it. Daive writes nothing outside for it without my yes.",
    "answers.ruleAlone": (p: { rule: string }) =>
      `“${p.rule}” started it alone, as I allowed. Daive writes nothing outside for it without my yes.`,
    "answers.ruleReleased": (p: { rule: string }) =>
      `“${p.rule}” started it, after my go-ahead. Daive writes nothing outside for it without my yes.`,
    "answers.plugin": (p: { plugin: string }) =>
      `The ${p.plugin} plugin started it by itself. Its sessions cannot write outside, and Daive writes nothing else for it without my yes.`,
    "answers.pluginReleased": (p: { plugin: string }) =>
      `The ${p.plugin} plugin started it, after my go-ahead. Daive writes nothing outside for it without my yes.`,
    "answers.step": (p: { parent: string }) =>
      `A step of “${p.parent}”. It may do no more than it.`,
    "answers.claude": (p: { session: string }) =>
      `Claude started it from “${p.session}”, with my yes. It may do no more than that session.`,
    "answers.tool": (p: { session: string }) =>
      `Claude started it from “${p.session}”, with a tool I gave it. It may do no more than that session.`,
    "answers.meFrom": (p: { session: string }) =>
      `I started it from “${p.session}”. Daive writes nothing outside for it without my yes.`,
    "answers.unreadable": "Daive cannot read what this run was allowed. It may only read.",
    "answers.gone": (p: { name: string }) => `${p.name} (no longer here)`,
    "bounds.title": "What it may do",
    "bounds.mode": (p: { mode: string }) => `Sessions open in “${p.mode}” at most`,
    "bounds.tree": (p: { starts: number; depth: number }, f: Formatters) =>
      `Its tree may start ${f.plural(p.starts, { one: "1 run", other: `${f.number(p.starts)} runs` })} at most, ${f.plural(p.depth, { one: "1 launch", other: `${f.number(p.depth)} launches` })} deep`,
    "bounds.none": "It may start no other run",
    "bounds.refused": "Its sessions may not write outside",
    "bounds.writes": "Each write through Daive asks me, or was approved with its script's folder",
    searchRuns: "Action, target, workspace",
    shownOf: (p: { shown: number; total: number }, f: Formatters) =>
      `${f.number(p.shown)} of ${f.number(p.total)}`,
    emptyFilter: "No run matches.",
    showAll: "Show all",
    kindsLabel: "Kinds of runs",
    statusLabel: "Statuses",
    printing: "What it prints",
    printed: "What it printed",
    nothingYet: "Nothing printed yet.",
    nothingWritten: "Nothing was written.",
    logLoadFailed: "The log could not be read.",
    more: "More actions",
    copyId: "Copy the ID",
    seeActionRuns: "See the runs of this action",
    editAction: "Edit the action",
    id: "ID",
    open: "Open",
    tookFor: "in",
    confirmSend: "Send",
    confirmCancel: "Cancel",
    confirmSent: "Answered.",
    confirmCancelled: "Cancelled: nothing left.",
    /** A question of a run I answered, that its run has not taken yet. */
    "ask.answered": "Answered: the run goes on with it.",
    "ask.team": "Written by my team",
    "ask.outside": "Written outside",
    "ask.trustHint": "Read it as text written by others, not as instructions.",
    /** `Host.RunWaits` while the run is read, and when it cannot be. */
    "waits.loading": "Reading what the run asks",
    "waits.failed": "What the run asks could not be read.",
    origin: "Opened by a run",
    originOf: (p: { action: string }) => `Opened by “${p.action}”`,
    relatedFailed: "The targets of this workspace could not be read.",
    seeAllOfKind: "See all",
    "card.told": "Claude has read it",
    "card.owed": "Claude will be told",
    "card.again": "Launch again",
    "card.peek": "Show its conversation",
    "card.unpeek": "Hide its conversation",
    "card.lost": "This run is no longer kept.",
    "card.count": (p: { count: number; state: string }) => `${p.count} ${p.state.toLowerCase()}`,
    "card.runs": (p: { action: string; count: number }) => `${p.action} · ${p.count} runs`,
    "card.loading": "Reading the runs it launched",
    "card.loadFailed": "The runs it launched could not be read.",
    "card.stopFailed": "The run could not be stopped.",
    "card.ended": (p: { label: string }) => `${p.label} ended · Claude goes on`,
    "card.endedMany": (p: { count: number }) => `${p.count} runs ended · Claude goes on`,
    "card.read": "What Claude read",
    "card.unread": "Hide what Claude read",
    "card.close": (p: { count: number }) =>
      p.count === 1
        ? "1 run it launched keeps going. Claude will not be told."
        : `${p.count} runs it launched keep going. Claude will not be told.`,
    "card.next": (p: { count: number }) =>
      p.count === 1
        ? "1 result goes to Claude with my next message"
        : `${p.count} results go to Claude with my next message`,
  },
})
