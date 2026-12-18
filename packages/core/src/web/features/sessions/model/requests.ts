import {
  type CommandEnd,
  type PermissionDecision,
  type PermissionRequest,
  ranCommandOf,
  type Session,
  SessionsMessages,
} from "@daive/sdk/contracts"
import type { Text } from "@daive/sdk/i18n"
import { ASK_USER_QUESTION, EXIT_PLAN_MODE, type RequestItem } from "./conversationModel.ts"

/**
 * The request cards, and the secret a tool asks me to type (`request.secret`): its
 * card writes the value to the vault itself, never in the answer.
 */
export type RequestKind = "permission" | "question" | "plan" | "confirm" | "secret"

export const requestKindOf = (request: PermissionRequest): RequestKind =>
  request.tool === ASK_USER_QUESTION
    ? "question"
    : request.tool === EXIT_PLAN_MODE
      ? "plan"
      : request.secret !== undefined
        ? "secret"
        : request.preview !== null
          ? "confirm"
          : "permission"

/**
 * Where a request stands for the person:
 * - `waiting`: Claude waits on it now;
 * - `parked`: nobody answered in time, Claude stopped there; answering resumes the session;
 * - `answered`: it was answered (the card folds to one line);
 * - `closed`: it no longer waits, unanswered (its answer ended, or the process closed).
 */
export type RequestState = "waiting" | "parked" | "answered" | "closed"

/** Where a request nobody answered stands, and the request as the session holds it now. */
export interface PendingState {
  readonly state: Exclude<RequestState, "answered">
  /** `null` when the session does not hold it (any more, or yet). */
  readonly request: PermissionRequest | null
}

/** Where the request `id` stands in `session` while nobody answered it. */
export const pendingStateOf = (
  id: string,
  session: Pick<Session, "pending" | "status">,
): PendingState => {
  const pending = session.pending.find((one) => one.id === id)
  // The conversation and the session come by two streams: a request just asked may not be in
  // `pending` yet while the answer is still under way.
  if (pending === undefined) {
    return { state: session.status === "running" ? "waiting" : "closed", request: null }
  }
  return { state: pending.parkedAt === undefined ? "waiting" : "parked", request: pending }
}

/** Where `item` stands, from its answer, else from what the session holds (`pendingStateOf`). */
export const requestStateOf = (
  item: RequestItem,
  session: Pick<Session, "pending" | "status">,
): RequestState => stateOfItem(item, pendingStateOf(item.request.id, session))

/** Where `item` stands, its answer first, else as `pending` says. */
export const stateOfItem = (item: RequestItem, pending: PendingState): RequestState =>
  item.answer !== null ? (item.answer.decision === null ? "closed" : "answered") : pending.state

/**
 * The time on a request card's header: while it waits, when it will park if I
 * do not answer, as long as that is still ahead (the server parks it at its next tick, up to
 * 30 s later); once parked, since when. A card I can answer never reads as already set aside.
 */
export type RequestTime =
  | { readonly kind: "parksAt"; readonly at: number }
  | { readonly kind: "parkedSince"; readonly at: number }

export const requestTimeOf = (
  request: Pick<PermissionRequest, "parksAt" | "parkedAt">,
  state: RequestState,
  now: number,
): RequestTime | null => {
  if (state === "parked" && request.parkedAt !== undefined) {
    return { kind: "parkedSince", at: request.parkedAt }
  }
  if (state === "waiting" && request.parksAt !== undefined && request.parksAt > now) {
    return { kind: "parksAt", at: request.parksAt }
  }
  return null
}

const PARKED = SessionsMessages.text("parked")
/** The key of the notice that tells a request parked. */
export const PARKED_KEY = "key" in PARKED ? PARKED.key : null

/**
 * Whether a notice of the session says again what a card already says: "nobody answered in
 * time" while a parked card waits, with that very sentence on it. Once answered, the notice
 * stays, as what happened.
 */
export const saidByACard = (text: Text, session: Pick<Session, "pending">): boolean =>
  "key" in text &&
  text.key === PARKED_KEY &&
  session.pending.some((request) => request.parkedAt !== undefined)

/** The request as the session holds it now (its park time, its grants), else as it was asked. */
export const currentRequestOf = (
  request: PermissionRequest,
  session: Pick<Session, "pending">,
): PermissionRequest => session.pending.find((one) => one.id === request.id) ?? request

/** What "Always allow" would allow: nothing for a confirmed call or a question. */
export const grantsOf = (request: PermissionRequest): ReadonlyArray<string> =>
  requestKindOf(request) === "permission" ? (request.grants ?? []) : []

/** How an answered request reads, folded. */
export type Resolution =
  | { readonly kind: "allowed"; readonly always: ReadonlyArray<string> }
  | { readonly kind: "denied"; readonly reason: string }
  /** I ran its command myself ("Run it myself"): Claude got what it printed. */
  | { readonly kind: "ran"; readonly end: CommandEnd | null }
  | { readonly kind: "answered"; readonly answers: ReadonlyArray<string> }
  | { readonly kind: "approved" }
  | { readonly kind: "closed" }

export const resolutionOf = (item: RequestItem): Resolution => {
  const { answer, request } = item
  // Nobody answered: the answer or the process ended first.
  if (answer === null || answer.decision === null) return { kind: "closed" }
  const kind = requestKindOf(request)
  const decision = answer.decision
  if (!answer.allowed) {
    const reason = decision?._tag === "Deny" ? decision.reason : ""
    const ran = ranCommandOf(reason, { anywhere: true })
    return ran === null ? { kind: "denied", reason } : { kind: "ran", end: ran.end }
  }
  if (kind === "question") {
    return {
      kind: "answered",
      answers: decision?._tag === "Answer" ? Object.values(decision.answers) : [],
    }
  }
  if (kind === "plan") return { kind: "approved" }
  return {
    kind: "allowed",
    always: decision?._tag === "Allow" && decision.always === true ? grantsOf(request) : [],
  }
}

/** A question of an `AskUserQuestion` call, with the options Claude offers. */
export interface Question {
  readonly question: string
  /** Its short header, shown as a chip. */
  readonly header: string
  readonly multiSelect: boolean
  readonly options: ReadonlyArray<{ readonly label: string; readonly description: string }>
}

const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null ? (value as Readonly<Record<string, unknown>>) : {}

/** The questions of an `AskUserQuestion` call, as far as its input holds them. */
export const questionsOf = (input: unknown): ReadonlyArray<Question> => {
  const questions = recordOf(input).questions
  if (!Array.isArray(questions)) return []
  return questions.flatMap((one: unknown): ReadonlyArray<Question> => {
    const { question, options, header, multiSelect } = recordOf(one)
    if (typeof question !== "string" || !Array.isArray(options)) return []
    return [
      {
        question,
        header: typeof header === "string" ? header : "",
        multiSelect: multiSelect === true,
        options: options.flatMap((option: unknown) => {
          const { label, description } = recordOf(option)
          if (typeof label !== "string") return []
          return [{ label, description: typeof description === "string" ? description : "" }]
        }),
      },
    ]
  })
}

/** What the person picked for one question: options, and what they typed in "Other". */
export interface Choice {
  readonly options: ReadonlyArray<string>
  readonly other: string
}

export const NO_CHOICE: Choice = { options: [], other: "" }

/**
 * `pick` once the option `label` is pressed: a single choice replaces (and clears "Other"), a
 * multiple one adds or removes.
 */
export const toggle = (question: Question, pick: Choice, label: string): Choice => {
  if (!question.multiSelect) {
    return pick.options[0] === label ? NO_CHOICE : { options: [label], other: "" }
  }
  return pick.options.includes(label)
    ? { ...pick, options: pick.options.filter((one) => one !== label) }
    : { ...pick, options: [...pick.options, label] }
}

/** `pick` once "Other" reads `other`: a single choice drops the option picked. */
export const typeOther = (question: Question, pick: Choice, other: string): Choice =>
  question.multiSelect || other === "" ? { ...pick, other } : { options: [], other }

/** One question's answer, as Claude reads it; `null` while nothing is picked. */
export const answerOf = (question: Question, pick: Choice): string | null => {
  const labels = question.options.map((option) => option.label)
  const picked = labels.filter((label) => pick.options.includes(label))
  const all = pick.other.trim() === "" ? picked : [...picked, pick.other.trim()]
  return all.length === 0 ? null : all.join(", ")
}

/** The answers of every question, `null` until each one has one. */
export const answersOf = (
  questions: ReadonlyArray<Question>,
  picks: Readonly<Record<string, Choice>>,
): Readonly<Record<string, string>> | null => {
  const answers: Record<string, string> = {}
  for (const question of questions) {
    const answer = answerOf(question, picks[question.question] ?? NO_CHOICE)
    if (answer === null) return null
    answers[question.question] = answer
  }
  return answers
}

/** The plan of an `ExitPlanMode` call. */
export const planTextOf = (input: unknown): string => {
  const plan = recordOf(input).plan
  return typeof plan === "string" ? plan : ""
}

/**
 * A plan as its card shows it: its first heading lifted to the card's header ("Plan" alone,
 * which the card already says, dropped), the rest as the body; a plan without one, whole.
 */
export const planPartsOf = (plan: string): { readonly title: string; readonly body: string } => {
  const lines = plan.split("\n")
  const at = lines.findIndex((line) => line.trim() !== "")
  const heading = at === -1 ? null : /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(lines[at] ?? "")
  if (heading === null) return { title: "", body: plan }
  const title = (heading[1] ?? "").trim()
  return {
    title: /^plan\s*:?$/i.test(title) ? "" : title.replace(/^plan\s*:\s*/i, ""),
    body: lines
      .slice(at + 1)
      .join("\n")
      .replace(/^\s*\n/, ""),
  }
}

/** The first request that waits for the person in `session`, the one a key answers. */
export const firstWaiting = (session: Pick<Session, "pending">): PermissionRequest | null =>
  session.pending[0] ?? null

/** Whether `decision` lets the call through. */
export const allows = (decision: PermissionDecision) => decision._tag !== "Deny"
