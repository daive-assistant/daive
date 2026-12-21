import { type Value, type WhenWords, type Workspace, whenWordsOf } from "@daive/sdk/contracts"
import { NEW_SESSION } from "./document.ts"

/** What a sentence typed on the schedules' page says: when, what, where, and its label. */
export interface Sentence {
  readonly when: WhenWords | null
  /** A `subjectKey`; `"session:new"` when no name matches. */
  readonly action: string
  /** `{ message }` for `"session:new"`, nothing for an action named. */
  readonly inputs: Readonly<Record<string, Value>>
  /** The id of the workspace it runs in: said at its end (`in api`), or the only one known. */
  readonly workspace: string | null
  readonly label: string
}

/** An action the sentence may name: its `subjectKey` and its label, already in words. */
export interface KnownAction {
  readonly key: string
  readonly label: string
}

/** What `sentenceOf` reads besides the text. */
export interface SentenceContext {
  /** `CatalogSnapshot.launchables`, never its `unlisted`: an unlisted action only I launch. */
  readonly launchables: ReadonlyArray<KnownAction>
  readonly workspaces: ReadonlyArray<Workspace>
  readonly now: number
  readonly zone: string
}

/** The longest label a sentence gives a new session's schedule. */
export const SENTENCE_LABEL_AT_MOST = 60

/** How many close actions are offered while I type. */
export const NEAR_ACTIONS = 3

/** The verbs that may lead a sentence that names an action: « run weekly digest ». */
const VERBS = ["run", "start", "launch"] as const

/** What separates the pieces of a sentence once its moment is taken out. */
const EDGE = /^[\s,;:.]+|[\s,;:.]+$/g

/** A name or label as two of them are compared: case, dashes, underscores and spaces equal. */
export const foldName = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[-_\s]+/g, " ")
    .trim()

/** The name of an action, from its `subjectKey`: what follows its kind. */
const nameOfKey = (key: string): string => key.slice(key.indexOf(":") + 1)

/** `text` without the parts `spans` cover, each piece trimmed of what separated it, kept as typed. */
const withoutSpans = (text: string, spans: ReadonlyArray<readonly [number, number]>): string => {
  const pieces: Array<string> = []
  let at = 0
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    pieces.push(text.slice(at, from))
    at = Math.max(at, to)
  }
  pieces.push(text.slice(at))
  return pieces
    .map((piece) => piece.replace(EDGE, ""))
    .filter((piece) => piece !== "")
    .join(" ")
}

/**
 * A final `in <workspace>` whose name is known: the rest before it and that workspace (the longest
 * name that fits), else `null`.
 */
const finalWorkspaceOf = (
  rest: string,
  workspaces: ReadonlyArray<Workspace>,
): { readonly rest: string; readonly workspace: Workspace } | null => {
  const low = rest.toLowerCase()
  const fits = workspaces
    .filter((one) => {
      const tail = `in ${one.name.toLowerCase()}`
      return low === tail || low.endsWith(` ${tail}`)
    })
    .toSorted((a, b) => b.name.length - a.name.length)
  const workspace = fits[0]
  if (workspace === undefined) return null
  const cut = rest.length - `in ${workspace.name}`.length
  return { rest: rest.slice(0, cut).replace(EDGE, ""), workspace }
}

/** `rest` without a leading verb (`run`, `start`, `launch`), to compare it to the actions. */
const withoutVerb = (rest: string): string => {
  const low = rest.toLowerCase()
  for (const verb of VERBS) {
    if (low.startsWith(`${verb} `)) return rest.slice(verb.length + 1).trim()
  }
  return rest
}

/** The action `rest` names exactly, by its label or its name: case, dashes and spaces equal. */
const namedAction = (
  rest: string,
  launchables: ReadonlyArray<KnownAction>,
): KnownAction | undefined => {
  const wanted = foldName(withoutVerb(rest))
  if (wanted === "") return undefined
  return launchables.find(
    (one) => foldName(one.label) === wanted || foldName(nameOfKey(one.key)) === wanted,
  )
}

/** What is left of `text` once its moment and a final known workspace are taken out. */
const restOf = (
  text: string,
  context: SentenceContext,
): {
  readonly when: WhenWords | null
  readonly rest: string
  readonly workspace: Workspace | null
} => {
  const when = whenWordsOf(text, context.now, context.zone)
  const rest = withoutSpans(text, when?.spans ?? [])
  const final = finalWorkspaceOf(rest, context.workspaces)
  if (final !== null) return { when, rest: final.rest, workspace: final.workspace }
  const only = context.workspaces.length === 1 ? (context.workspaces[0] ?? null) : null
  return { when, rest, workspace: only }
}

/**
 * The sentence `text` (« every weekday at 8, summarize what merged yesterday in api »): its moment
 * (`whenWordsOf`) taken out, then a final `in <workspace>` whose name is known, then a leading verb
 * (`run`, `start`, `launch`); what is left names an action when it is exactly one's label or name
 * (case, dashes and spaces equal). Else all that is left is the message of a new session, word for
 * word, and its label is that message cut at 60 characters. One workspace known: it is that one.
 * Pure.
 */
export const sentenceOf = (text: string, context: SentenceContext): Sentence => {
  const { when, rest, workspace } = restOf(text, context)
  const named = namedAction(rest, context.launchables)
  if (named !== undefined) {
    return {
      when,
      action: named.key,
      inputs: {},
      workspace: workspace?.id ?? null,
      label: named.label.slice(0, SENTENCE_LABEL_AT_MOST).trim(),
    }
  }
  return {
    when,
    action: NEW_SESSION,
    inputs: rest === "" ? {} : { message: rest },
    workspace: workspace?.id ?? null,
    label: rest.slice(0, SENTENCE_LABEL_AT_MOST).trim(),
  }
}

/** How close `wanted` is to `candidate`, both folded: 0 for not at all. */
const closeness = (wanted: string, candidate: string): number => {
  if (candidate === "" || wanted === "") return 0
  if (candidate.startsWith(wanted)) return 3
  if (candidate.includes(wanted)) return 2
  const words = wanted.split(" ").filter((word) => word.length > 2)
  const shared = words.filter((word) => candidate.includes(word)).length
  // Half its words at least: a long message that shares one word with an action is not close.
  return shared > 0 && shared * 2 >= words.length ? shared / words.length : 0
}

/**
 * The actions close to what `text` names, while I type, the closest first, at most `NEAR_ACTIONS`:
 * never the one it names exactly (it is already taken), and nothing when nothing is close. The
 * sentence never takes one of them by itself: I pick it. Pure.
 */
export const nearActionsOf = (
  text: string,
  context: SentenceContext,
): ReadonlyArray<KnownAction> => {
  const { rest } = restOf(text, context)
  if (namedAction(rest, context.launchables) !== undefined) return []
  const wanted = foldName(withoutVerb(rest))
  if (wanted === "") return []
  return context.launchables
    .map((one) => ({
      one,
      score: Math.max(
        closeness(wanted, foldName(one.label)),
        closeness(wanted, foldName(nameOfKey(one.key))),
      ),
    }))
    .filter((scored) => scored.score > 0)
    .toSorted((a, b) => b.score - a.score || a.one.label.localeCompare(b.one.label))
    .slice(0, NEAR_ACTIONS)
    .map((scored) => scored.one)
}
