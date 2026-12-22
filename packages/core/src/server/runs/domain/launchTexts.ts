import { coreCatalogs, type Issue, issueText, type Need, type Text } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"

/**
 * What Claude reads of the core's tools of a session (`core_find_actions`, `core_runs`, and the
 * launch of a later step): fixed sentences, in English, chosen by the state. Never what the person
 * reads, which is a `Text`.
 */
export const LAUNCH_TEXTS = {
  ended: "Ended. Go on.",
  none: "The person has no action yet.",
  working: "Still working. Its result will come to you as a message: finish your answer now.",
  needsPerson: "It waits for the person, who sees it in this conversation. Finish your answer now.",
  held: (why: string) =>
    `It waits its turn (${why}). Its result will come to you as a message: finish your answer now.`,
  interrupted: "It was interrupted. The person can resume it.",
  parked:
    "The person has not answered yet. If they launch it later, its result will come to you as a message. Do not ask again.",
  declined: (reason: string) =>
    `The person chose not to launch it${reason === "" ? "" : `: ${reason}`}. Do not launch it again unless they ask.`,
  unknownAction: (name: string) => `There is no action ${name}. Call core_find_actions.`,
  ambiguous: (text: string, kinds: string) =>
    `${text} can be several things (${kinds}). Give its URL.`,
  unknownTarget: (text: string) => `Daive cannot read ${text}.`,
  tooMany: (max: number) => `At most ${max} targets in one launch.`,
  tooDeep: "This conversation may not launch more runs.",
  notYours: (run: string) => `No run ${run} was launched by you from this conversation.`,
  noAction: (name: string) => `There is no action ${name} any more.`,
  tooLong: (seconds: number) => `It had not ended after ${seconds} s: Daive stopped it.`,
  unanswered: "The person did not answer what it asked in time: Daive stopped it.",
  mine: (run: string) => `The person launched ${run} themselves: ask them before stopping it.`,
} as const

/**
 * `Text` as Claude reads it, in English: a literal as written, a key of the core rendered, and a
 * key of a plugin with its parameters, `scripts.end.threw (reason: No such user)` (the core holds
 * no plugin's catalog, and what went wrong is in the parameters).
 */
export const englishReader = () => {
  const registry = new CatalogRegistry({ warn: () => undefined })
  for (const catalog of coreCatalogs) registry.register(catalog)
  const englishOf = (text: Text): string => {
    if ("literal" in text) return text.literal
    // Its parameters first: a sentence of the core may hold one of a plugin.
    const params = Object.entries(text.params ?? {}).map(
      ([name, value]) => [name, typeof value === "object" ? englishOf(value) : value] as const,
    )
    if (registry.hasCatalogsOf({ key: text.key })) {
      return registry.render({ key: text.key, params: Object.fromEntries(params) }, "en")
    }
    const said = params.map(([name, value]) => `${name}: ${value}`)
    return said.length === 0 ? text.key : `${text.key} (${said.join(", ")})`
  }
  const issueEnglish = (issue: Issue): string => englishOf(issueText(issue))
  return { englishOf, issueEnglish }
}

export type English = ReturnType<typeof englishReader>

/**
 * Why a launch cannot start, in English: what Claude reads to fix its call. The same sentences as
 * the scripts' (`needsEnglish` of the scripts' `calls.ts`): the core imports no plugin.
 */
export const needsEnglish = (
  needs: ReadonlyArray<Need>,
  fallback: Text,
  { englishOf, issueEnglish }: English,
): string => {
  if (needs.length === 0) return `Daive did not launch it: ${englishOf(fallback)}`
  const clause = (need: Need): string => {
    switch (need._tag) {
      case "Issues":
        return `it has problems (${need.issues.map(issueEnglish).join("; ")})`
      case "NotOffered":
        return need.only === undefined
          ? `it is not offered on ${need.kind}`
          : `it only runs in ${need.only.length === 1 ? "the workspace" : "the workspaces"} ${need.only.join(", ")}`
      case "Target":
        return `it needs a target of kind ${need.kind} (role ${need.role}): pass it in targets`
      case "TargetGone":
        return `a target cannot be read again (${englishOf(need.reason)})`
      case "TooMany":
        return `it takes at most ${need.max} targets for ${need.role}`
      case "Workspace":
        return "it needs a workspace, which only the person can pick: pass a target, or launch it from Daive"
      case "NoWorkspace":
        return `no workspace can hold it (${englishOf(need.reason)})`
      case "Checkout":
        return `its checkout cannot be planned (${englishOf(need.reason)})`
      case "Input":
        return need.issue === null
          ? `the input ${need.name} is missing`
          : `the input ${need.name} is wrong (${issueEnglish(need.issue)})`
      case "Reading":
        return `the input ${need.name} still waits for a read`
      case "Changed":
        return "what would run changed since it was planned"
      case "Busy":
        return `it already runs on ${need.target.kind} ${need.target.id} (run ${need.run})`
    }
  }
  return `Daive cannot start it: ${needs.map(clause).join("; ")}.`
}
