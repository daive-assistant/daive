import { Schema } from "effect"
import { Subject } from "../actions/Action.ts"
import { Text } from "../values/Text.ts"
import { LabelledRef } from "../values/Value.ts"

/**
 * My actions as subagents of a session: Claude Code knows each under a key (what follows
 * `@agent-`), works in the session's folder with the session's rights, and asks me before it
 * starts unless I named it or an event let it start alone. A subagent is not a run: no queue, no
 * `Grant`. Pure.
 */

export const SUBAGENT_LIMITS = {
  /** Actions offered to one session. */
  offered: 20,
  /** Characters of the task I may give it on its card. */
  task: 20_000,
  /** Characters of what it is told (its instructions, rendered). */
  brief: 40_000,
} as const

/** Claude Code's own agent types, compared without case: a key never takes one of them. */
export const RESERVED_SUBAGENTS = [
  "general-purpose",
  "fork",
  "main-session",
  "explore",
  "plan",
  "statusline-setup",
] as const

/** One of my actions Claude Code knows as a subagent of this session. */
export const SubagentInfo = Schema.Struct({
  /** What follows `@agent-`. */
  key: Schema.String,
  subject: Subject,
  label: Text,
  description: Text,
  /** The target of the session its binding takes. */
  target: LabelledRef,
  where: Schema.Struct({
    /** The session's folder. */
    folder: Schema.String,
    /** Its branch now; `null`: none (detached, or not a repository). */
    branch: Schema.NullOr(Schema.String),
    /** The branch the action expects: the target's own, when its placement wants it. */
    wants: Schema.NullOr(Schema.String),
    /** As a run, it would get a worktree of its own. */
    apart: Schema.Boolean,
  }),
  /** Claude Code holds another definition under this key: Daive's is not the one it runs. */
  shadowed: Schema.Boolean,
})
export type SubagentInfo = typeof SubagentInfo.Type

/** A call of a subagent Claude made and I have not answered: in the request of its session. */
export const SubagentDraft = Schema.Struct({
  ...SubagentInfo.fields,
  /** The call's `description`. */
  says: Schema.String,
  /** The call's `prompt`, as Claude wrote it. */
  asked: Schema.String,
  /** The event of the letter that offered it, if one did. */
  because: Schema.NullOr(
    Schema.Struct({
      event: Schema.String,
      name: Schema.String,
      target: Schema.String,
      at: Schema.Number,
    }),
  ),
  /** It could start alone for this event, and did since my last message. */
  aloneUsed: Schema.Boolean,
  /** It is no longer offered: my yes is refused. */
  gone: Schema.Boolean,
})
export type SubagentDraft = typeof SubagentDraft.Type

const isReserved = (key: string): boolean =>
  (RESERVED_SUBAGENTS as ReadonlyArray<string>).includes(key.toLowerCase())

const isTaken = (key: string, taken: ReadonlySet<string>): boolean => {
  const lower = key.toLowerCase()
  for (const one of taken) if (one.toLowerCase() === lower) return true
  return false
}

/**
 * The key of `subject` among `taken`: its name; `<kind>-<name>` when the name is reserved by
 * Claude Code or already taken; then `<kind>-<name>-2`, `-3`… Compared without case.
 */
export const subagentKeyOf = (subject: Subject, taken: ReadonlySet<string>): string => {
  if (!isReserved(subject.name) && !isTaken(subject.name, taken)) return subject.name
  const base = `${subject.kind}-${subject.name}`
  if (!isReserved(base) && !isTaken(base, taken)) return base
  for (let n = 2; ; n++) {
    const key = `${base}-${n}`
    if (!isTaken(key, taken)) return key
  }
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * The keys of `keys` that `text` names as `@agent-<key>`, each a whole word (`@agent-rebased`
 * does not name `rebase`), each once, in the order they first appear.
 */
export const mentionedKeysOf = (
  text: string,
  keys: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const found: Array<{ readonly key: string; readonly at: number }> = []
  for (const key of new Set(keys)) {
    if (key === "") continue
    const mention = new RegExp(`(?<![\\w@-])@agent-${escapeRegExp(key)}(?![\\w-])`, "u")
    const match = mention.exec(text)
    if (match !== null) found.push({ key, at: match.index })
  }
  return found.sort((a, b) => a.at - b.at).map((one) => one.key)
}
