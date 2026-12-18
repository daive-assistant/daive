import {
  DraftMessages,
  draftLabelOf,
  draftOfLabel,
  isTextKey,
  isUnderWay,
  type Session,
  type Text,
} from "@daive/sdk/contracts"
import { ScriptMessages } from "../../messages.ts"
import type { SaveApproval, ScriptDraftState } from "../../shared/rpcs.ts"
import { SCRIPT_FILE, SCRIPT_PROGRAM } from "../../shared/script.ts"
import type { Disk } from "./buffer.ts"

/**
 * Claude beside the editor, and the drafts it writes in: which sessions are the Author's about what
 * the editor shows, whether one is in a turn, how a draft on disk reads as the editor's buffer, and
 * what refuses its first save. Pure.
 */

/** How the server's Author marks its sessions: their origin's plugin and kind. */
const AUTHOR = { plugin: "scripts", kind: "author" } as const

/** What the Author docked beside the editor is tied to: a draft, or a script of mine. */
export type AuthorSubject = { readonly draft: string } | { readonly script: string }

/** Its sessions' origin label: `draft:<id>` for a draft, the script's name for a script. */
export const labelOfSubject = (subject: AuthorSubject): string =>
  "draft" in subject ? draftLabelOf(subject.draft) : subject.script

/** Whether `session` is one of the Author's about what `label` names. */
export const isAuthorOf = (session: Pick<Session, "origin">, label: string): boolean =>
  session.origin?.plugin === AUTHOR.plugin &&
  session.origin.kind === AUTHOR.kind &&
  session.origin.label === label

/**
 * Whether one of the Author's sessions about `label` is in a turn: Claude may write in the folder
 * at any moment, and the server refuses a save until the turn ends.
 */
export const authorWriting = (
  sessions: ReadonlyArray<Pick<Session, "origin" | "status">>,
  label: string,
): boolean => sessions.some((one) => isAuthorOf(one, label) && isUnderWay(one.status))

/** The drafts one of the Author's sessions is in a turn in, by id. */
export const draftsBeingWritten = (
  sessions: ReadonlyArray<Pick<Session, "origin" | "status">>,
): ReadonlySet<string> =>
  new Set(
    sessions.flatMap((one) => {
      if (one.origin?.plugin !== AUTHOR.plugin || one.origin.kind !== AUTHOR.kind) return []
      const draft = draftOfLabel(one.origin.label)
      return draft !== null && isUnderWay(one.status) ? [draft] : []
    }),
  )

/** A draft as its watch reads it, not gone. */
export type DraftOnDisk = Extract<ScriptDraftState, { readonly _tag: "Draft" }>

/**
 * The draft as the editor's buffer follows it: no name before its first save, and its `base` (its
 * two files) as the digest a write of the editor names.
 */
export const diskOfDraft = (draft: DraftOnDisk): Disk => ({
  digest: draft.base,
  draft: { name: "", file: draft.file, code: draft.code },
})

/**
 * What "Create the script" approves beyond what the editor shows, as the note beside it tells it:
 * the writes it declares and the other files of the folder (the helpers Claude wrote), all new to
 * me. Nothing to say of a draft that has neither.
 */
export const draftApprovalOf = (draft: Pick<DraftOnDisk, "digest" | "others">): SaveApproval => ({
  digest: draft.digest,
  unseen: true,
  approved: false,
  shownChanged: [SCRIPT_FILE, SCRIPT_PROGRAM],
  others: draft.others.map((path) => ({ path, changed: true })),
  writes: [],
})

/**
 * Why a save was refused, where I can act on it: Claude is in a turn (`busy`: I wait or stop it,
 * beside the conversation), the draft changed since the editor showed it (`changed`: I look at
 * it, then save again), or anything else (`other`: a name taken, problems), said where I saved.
 */
export const refusalOf = (message: Text): "busy" | "changed" | "other" => {
  if (!isTextKey(message)) return "other"
  if (
    message.key === `${ScriptMessages.namespace}.refused.authorBusy` ||
    message.key === `${DraftMessages.namespace}.authorBusy`
  ) {
    return "busy"
  }
  if (
    message.key === `${ScriptMessages.namespace}.refused.draftChanged` ||
    message.key === `${DraftMessages.namespace}.changed`
  ) {
    return "changed"
  }
  return "other"
}

/** What a draft was made from, as `CreateScriptDraft` names it. */
export type DraftOrigin =
  | { readonly _tag: "Claude" }
  | { readonly _tag: "Copy"; readonly name: string }
  | { readonly _tag: "Starter"; readonly starter: string }

const CLAUDE = "claude"
const COPY = "copy:"
const STARTER = "starter:"

/** The origin a new draft is made with: Claude first, then a copy, then a starter; else none. */
export const originOf = (options: {
  readonly claude: boolean
  readonly from: string | null
  readonly starter: string | null
}): string | null =>
  options.claude
    ? CLAUDE
    : options.from !== null
      ? `${COPY}${options.from}`
      : options.starter !== null
        ? `${STARTER}${options.starter}`
        : null

/** A draft's origin as the list says it; `null` for one it does not know. */
export const readOrigin = (origin: string): DraftOrigin | null =>
  origin === CLAUDE
    ? { _tag: "Claude" }
    : origin.startsWith(COPY)
      ? { _tag: "Copy", name: origin.slice(COPY.length) }
      : origin.startsWith(STARTER)
        ? { _tag: "Starter", starter: origin.slice(STARTER.length) }
        : null
