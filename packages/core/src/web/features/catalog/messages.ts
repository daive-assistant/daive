import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** `n` as an English ordinal: 1st, 2nd, 3rd, 4th, 11th, 22nd. */
const ordinalOf = (n: number): string => {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`
}

/**
 * What the actions menu, the next step, the launch dialog and the target chips say, namespace
 * `web.catalog`. The planner's own sentences come from the server's catalog (`core.launch`).
 */
export const CatalogWebMessages = defineMessages("web.catalog", {
  en: {
    actions: "Actions",
    actionsOf: (p: { target: string }) => `Actions of ${p.target}`,
    nextStepHint: "Recommended for this target.",
    unavailable: "Not available here.",
    nextStepAt: (p: { stage: string }) => `Recommended at the “${p.stage}” stage.`,
    nextStepIn: (p: { view: string }) => `Recommended in the “${p.view}” view.`,
    nextStepWhen: (p: { filter: string }) => `Recommended with the “${p.filter}” filter.`,
    nextStepAlso: (p: { actions: string }) => `Also suggested: ${p.actions}.`,
    loading: "Reading the actions",
    noActions: "No action for this target.",
    noActionMatches: "No action matches this filter.",
    filterActions: "Filter the actions",
    readFailed: "This target could not be read.",
    launch: "Launch",
    launching: "Launching",
    /** `Host.LaunchButton`: what it keeps of a run before, said under it. */
    "launchButton.keeps": (p: { run: string }) => `Keeps the steps of “${p.run}”`,
    "launchButton.keepsUnknown": "Keeps the steps of a run before",
    "launchButton.adopts": (p: { run: string }) => `Starts from “${p.run}”`,
    "launchButton.adoptsUnknown": "Starts from a run before",
    "launchButton.items": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, {
        one: "First item of each list",
        other: `First ${f.number(p.n)} items of each list`,
      }),
    "launchButton.shortcuts": "Launch",
    dryRun: "Dry run",
    /** The title of "Dry run": what it does, before I press it. */
    dryRunHint:
      "Runs it for real, but holds what it would write through Daive: I read it before anything leaves.",
    createSession: "Create the session",
    pickWorkspace: "I pick the workspace",
    noWorkspace: "A workspace comes first: the folder Claude will work in.",
    addWorkspace: "Add a workspace",
    launchTitle: "Launch an action",
    pickAction: "I pick the action to launch.",
    where: "Where",
    noneNeeded: "No workspace",
    whereLater: "Chosen once the fields are filled in.",
    whereTarget: "The target's, from its menu.",
    ready: "Ready to launch",
    "queue.startsNow": "Starts now",
    "queue.startsAround": (p: { at: number; position: number }, f: Formatters) =>
      `Starts around ${f.time(p.at)}, ${ordinalOf(p.position)} in line`,
    "queue.notBefore": (p: { at: number }, f: Formatters) => `Not before ${f.dateTime(p.at)}`,
    "queue.inLine": (p: { position: number }) =>
      `Waits in Up next, ${ordinalOf(p.position)} in line`,
    "queue.after": (p: { action: string; target: string }) =>
      `Starts after “${p.action}”, already working on ${p.target}.`,
    "queue.afterIts": (p: { action: string }) =>
      `Starts after “${p.action}”, already working on its target.`,
    "queue.afterFolder": (p: { action: string; folder: string }) =>
      `Starts after “${p.action}”, which writes in ${p.folder}.`,
    "queue.afterAnother": "Starts after another run, already working here.",
    "queue.startNow": "Start now",
    "batch.title": (p: { action: string; targets: string }) => `${p.action} · ${p.targets}`,
    /** How many targets a batch has, by the plural of their kind (`kind`, lower case), if known. */
    "batch.targetCount": (p: { n: number; kind: string }, f: Formatters) =>
      p.kind === ""
        ? f.plural(p.n, { one: "1 target", other: `${f.number(p.n)} targets` })
        : `${f.number(p.n)} ${p.kind}`,
    "batch.targets": "Targets",
    "batch.typed": "What I type here is the same for all of them.",
    "batch.ready": "ready",
    "batch.reading": "reading",
    "batch.readingOf": (p: { done: number; n: number }, f: Formatters) =>
      `Reading ${f.number(p.done)} of ${f.number(p.n)}`,
    "batch.more": (p: { n: number }, f: Formatters) => `${f.number(p.n)} more ready`,
    "batch.openAlone": "Open alone",
    "batch.need.branch": "needs a branch",
    "batch.need.workspace": "needs a workspace",
    "batch.need.unreadable": "could not be read",
    "batch.need.input": (p: { input: string }) => `needs ${p.input}`,
    "batch.need.queued": "already waits in the queue",
    "batch.need.other": "cannot launch here",
    "batch.count": (p: { n: number; ready: number }, f: Formatters) =>
      `${f.plural(p.n, { one: "1 target", other: `${f.number(p.n)} targets` })} · ${f.number(p.ready)} ready`,
    /** How many targets of a batch need one thing: `need` is a `BatchNeed`'s `_tag`. */
    "batch.countOf": (p: { n: number; need: string; input: string }, f: Formatters) => {
      const one = p.n === 1
      const n = f.number(p.n)
      switch (p.need) {
        case "branch":
          return `${n} ${one ? "needs" : "need"} a branch`
        case "workspace":
          return `${n} ${one ? "needs" : "need"} a workspace`
        case "unreadable":
          return `${n} could not be read`
        case "input":
          return `${n} ${one ? "needs" : "need"} ${p.input}`
        case "queued":
          return `${n} already ${one ? "waits" : "wait"} in the queue`
        default:
          return `${n} cannot launch here`
      }
    },
    "batch.startsAround": (p: { first: number; last: number }, f: Formatters) =>
      `Starts around ${f.time(p.first)} for the first, ≈ ${f.time(p.last)} for the last`,
    "batch.startsFirst": (p: { first: number }, f: Formatters) =>
      `Starts around ${f.time(p.first)} for the first`,
    "batch.inLine": "They take their turn in Up next.",
    "batch.noneReady": "None of these targets is ready.",
    "batch.launch": (p: { n: number }, f: Formatters) => `Launch ${f.number(p.n)}`,
    "batch.added": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, {
        one: "1 run added to the queue.",
        other: `${f.number(p.n)} runs added to the queue.`,
      }),
    "batch.addedRefused": (p: { n: number; refused: number }, f: Formatters) =>
      `${f.plural(p.n, { one: "1 run added.", other: `${f.number(p.n)} runs added.` })} ${f.number(p.refused)} refused.`,
    "batch.show": "Show",
    "queue.notStartedNow": "Not started now: it waits for its turn in Up next.",
    launchOptions: "More ways to launch",
    missing: (p: { items: string }) => `Missing: ${p.items}`,
    "missing.workspace": "a workspace to pick",
    "missing.reading": (p: { input: string }) => `${p.input} (being read)`,
    workspace: "Workspace",
    linked: "linked",
    whatRuns: "What will run",
    more: "More",
    "more.on": (p: { label: string }) => `${p.label}: on`,
    "more.off": (p: { label: string }) => `${p.label}: off`,
    subjectGone: "This action no longer exists.",
    subjectGoneHint: "The plugin that declared it is stopped, or its definition was removed.",
    targetGone: "This target could not be read again.",
    refused: "Daive refused this launch.",
    seeRun: "See the run",
    cancel: "Cancel",
    retry: "Retry",
    "need.notOffered": (p: { kind: string }) =>
      `This action does not launch on this kind of target: ${p.kind}.`,
    "need.elsewhere": (p: { workspaces: string }) => `This action only runs in ${p.workspaces}.`,
    "need.target": (p: { kind: string }) =>
      `Launches from a target of kind ${p.kind}: I open it from its menu.`,
    "need.tooMany": (p: { max: number }, f: Formatters) =>
      f.plural(p.max, {
        one: "One target at a time.",
        other: `At most ${f.number(p.max)} targets at a time.`,
      }),
    "need.workspace": "I pick the workspace to run in.",
    "need.input": (p: { input: string }) => `“${p.input}” is missing.`,
    "need.reading": (p: { input: string }) => `Reading “${p.input}”.`,
    "need.changed": "What would run changed since I opened this: I review it before launching.",
    "checkout.main": "main folder",
    "checkout.own": "an empty folder of its own",
    "checkout.existing": (p: { branch: string }) => `worktree ${p.branch}`,
    "checkout.isolated": (p: { branch: string }) => `new worktree ${p.branch}`,
    "checkout.isolatedFrom": (p: { branch: string; base: string }) =>
      `new worktree ${p.branch} (from ${p.base})`,
    "checkout.branch": (p: { branch: string }) => `branch ${p.branch}`,
    "source.typed": "typed",
    "source.target": "from the target",
    "source.workspace": "from the workspace",
    "source.value": "fixed value",
    "source.default": "default",
    "source.none": "empty",
    links: "Links",
    "certainty.guessed": "guessed",
    launchOnTarget: (p: { target: string }) => `Launch on ${p.target}`,
    recommendedHere: "Recommended here",
    noActionApplies: "No action applies here.",
    "group.fromTarget": "From the target",
    "group.toFill": "To fill in",
    launchedFromDaive: "Launched from Daive, on the workspace I pick.",
    launchedNowhere: "Launched from Daive. It needs no workspace.",
    sessionAnywhere: "A conversation with Claude Code, in a workspace I pick.",
    actsOutside:
      "Acts outside this machine (a forge, an API): what it writes is written for real. Each write asks me first, unless the action as I approved it declares it.",
    readsOutside: "Reads outside text",
    readsOutsideNote: (p: { inputs: string }) =>
      `Reads outside text: ${p.inputs}, quoted as untrusted.`,
    "policy.denied": (p: { tools: string }) => `Claude may not use here: ${p.tools}.`,
    "policy.daiveTools": (p: { tools: string }) => `The only Daive tools it gets: ${p.tools}.`,
    "policy.noDaiveTool": "It gets no Daive tool.",
    "policy.mode": "With this mode, Claude acts without asking me.",
    issuesTitle: "A problem keeps it from launching:",
    openInEditor: "Open in the editor",
    "kind.session": "Session",
    "draft.title": "Launch",
    "draft.titleMany": (p: { action: string; count: number }) =>
      `Launch ${p.action} on ${p.count} targets`,
    "draft.words": "Claude's words",
    "draft.launch": "Launch",
    "draft.launchMany": (p: { count: number }) => `Launch ${p.count}`,
    "draft.launching": "Launching",
    "draft.deny": "Don't launch",
    "draft.denyWhy": "Tell Claude why (optional)",
    "draft.nowhere": "Runs in no workspace, in an empty folder of its own.",
    "draft.here": "Runs in this session's folder.",
    "draft.hereFiles": (p: { count: number }, f: Formatters) =>
      `Runs in this session's folder: ${f.plural(p.count, {
        one: "1 uncommitted file is there",
        other: `${f.number(p.count)} uncommitted files are there`,
      })}.`,
    "draft.away": (p: { workspace: string }) => `Runs in the folder of ${p.workspace}.`,
    "draft.awayFiles": (p: { workspace: string; count: number }, f: Formatters) =>
      `Runs in the folder of ${p.workspace}: ${f.plural(p.count, {
        one: "1 uncommitted file is there",
        other: `${f.number(p.count)} uncommitted files are there`,
      })}.`,
    "draft.apart": (p: { base: string }) => `Runs in its own worktree, from ${p.base}.`,
    "draft.outside": "Claude read text written by others in this session. Check the values.",
    "draft.changedScript":
      "Its folder changed since I approved it: it runs, and each write asks me.",
    "draft.heldTarget": "Waits for the run on it",
    "draft.openRun": "Open",
    "draft.parked": "Needs me · Claude went on.",
    "draft.gone": "This action is gone.",
    "draft.stale": "What would run changed. Read it again.",
    "draft.noAnswer": "Daive did not answer. Nothing was launched that this card does not show.",
    "draft.note": "Why I changed it",
    "draft.changed": "Changed by me. Claude will know.",
    "draft.reset": "Back to Claude's",
    "draft.reading": (p: { target: string }) => `Reading ${p.target}`,
    "draft.unreadable": (p: { target: string }) => `${p.target} could not be read.`,
    "draft.retry": "Try again",
    "draft.change": "Change",
    "draft.changeOf": (p: { target: string }) => `Change ${p.target}`,
    "draft.find": "A reference or a URL",
    "draft.noTarget": (p: { query: string }) => `Nothing matches “${p.query}”.`,
    "draft.targets": "Targets",
    "draft.pickWorkspace": "The workspace it runs in",
    "draft.wake": "Wake Claude when it ends",
    "draft.none": "No action yet.",
    "draft.noMatch": (p: { query: string }) => `No action matches “${p.query}”.`,
    "draft.mention": "Run an action",
    "draft.problems": "Has problems",
    "draft.on": (p: { target: string }) => `on ${p.target}`,
    "draft.discard": "What I changed here will be lost.",
    "draft.discardYes": "Close it",
    "draft.keep": "Keep it",
    "draft.close": "Close",
  },
})
