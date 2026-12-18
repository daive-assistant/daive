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
    createSession: "Create the session",
    pickWorkspace: "I pick the workspace",
    noWorkspace: "A workspace comes first: the folder Claude will work in.",
    addWorkspace: "Add a workspace",
    launchTitle: "Launch an action",
    pickAction: "I pick the action to launch.",
    where: "Where",
    whereLater: "Chosen once the fields are filled in.",
    whereTarget: "The target's, from its menu.",
    ready: "Ready to launch",
    "queue.startsNow": "Starts now",
    "queue.startsAround": (p: { at: number; position: number }, f: Formatters) =>
      `Starts around ${f.time(p.at)}, ${ordinalOf(p.position)} in line`,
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
    "queue.notStartedNow": "Not started now: it waits for its turn in Up next.",
    launchOptions: "More ways to launch",
    missing: (p: { items: string }) => `Missing: ${p.items}`,
    "missing.workspace": "a workspace to pick",
    "missing.reading": (p: { input: string }) => `${p.input} (being read)`,
    workspace: "Workspace",
    linked: "linked",
    whatRuns: "What will run",
    subjectGone: "This action no longer exists.",
    subjectGoneHint: "The plugin that declared it is stopped, or its definition was removed.",
    targetGone: "This target could not be read again.",
    refused: "Daive refused this launch.",
    seeRun: "See the run",
    cancel: "Cancel",
    retry: "Retry",
    "need.notOffered": (p: { kind: string }) =>
      `This action does not launch on this kind of target: ${p.kind}.`,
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
  },
})
