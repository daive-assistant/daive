import {
  type PathCompletion,
  type Session,
  type TargetRef,
  WORKSPACE_KIND,
  WORKTREE_KIND,
  worktreeId,
} from "@daive/sdk/contracts"

/**
 * `@` in a session's composer, the pure part: the word the caret is in, which shortcut it reaches,
 * what a choice puts in the message, and what the session works on.
 */

/** A `@` word of the message: from its `@` to the end of the word; `query` what follows `@` up to the caret. */
export interface MentionToken {
  readonly start: number
  readonly end: number
  readonly query: string
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char)

/**
 * The `@` word the caret is in, or `null`: a word that starts with `@` (an address such as
 * `me@host` does not), the caret after its `@`.
 */
export const mentionAt = (text: string, caret: number): MentionToken | null => {
  let start = caret
  while (start > 0 && !isSpace(text[start - 1])) start--
  if (text[start] !== "@" || caret <= start) return null
  let end = caret
  while (end < text.length && !isSpace(text[end])) end++
  return { start, end, query: text.slice(start + 1, caret) }
}

/** What a `@` word reaches: the shortcut whose prefix it starts with, or files and folders. */
export type MentionMode<P> =
  | { readonly _tag: "Shortcut"; readonly provider: P; readonly query: string }
  | {
      readonly _tag: "Paths"
      readonly query: string
      /** The shortcuts whose prefix starts like the word, offered first. */
      readonly shortcuts: ReadonlyArray<P>
    }

/** The mode of the `@` word `query` among `providers`. */
export const modeOf = <P extends { readonly prefix: string }>(
  query: string,
  providers: ReadonlyArray<P>,
): MentionMode<P> => {
  const lower = query.toLowerCase()
  const provider = providers.find((one) => lower.startsWith(one.prefix))
  if (provider !== undefined) {
    return { _tag: "Shortcut", provider, query: query.slice(provider.prefix.length) }
  }
  return {
    _tag: "Paths",
    query,
    shortcuts: providers.filter((one) => one.prefix.startsWith(lower)),
  }
}

/**
 * What a path puts in the message: `@src/app.ts ` (a space: the word is done), a folder `@src/`
 * (no space: its names come next). A path with a space is quoted, as Claude Code reads it.
 */
export const pathMention = (completion: PathCompletion): string => {
  const quoted = /\s/.test(completion.path)
  if (completion.kind === "folder") {
    return quoted ? `@"${completion.path}/" ` : `@${completion.path}/`
  }
  return quoted ? `@"${completion.path}" ` : `@${completion.path} `
}

/**
 * The message with the word `token` replaced by `insert`, and where the caret goes. A space that
 * ends `insert` is not doubled; an empty `insert` takes one space after the word with it.
 */
export const replaceMention = (
  text: string,
  token: MentionToken,
  insert: string,
): { readonly text: string; readonly caret: number } => {
  const before = text.slice(0, token.start)
  let after = text.slice(token.end)
  let put = insert
  if ((put === "" || put.endsWith(" ")) && isSpace(after[0])) {
    if (put === "") after = after.slice(1)
    else {
      put = put.slice(0, -1)
      return { text: before + put + after, caret: before.length + put.length + 1 }
    }
  }
  return { text: before + put + after, caret: before.length + put.length }
}

/**
 * What a session works on, as a `@` shortcut is told (`MentionContext.targets`), the most precise
 * first: the targets of its run (`runTargets`, `null` while they are not read), then its worktree,
 * then its workspace, each once. `undefined` while its run's targets are not read: never a list
 * that would miss the most precise ones.
 */
export const mentionTargetsOf = (
  session: Pick<Session, "workspace" | "worktree">,
  runTargets: ReadonlyArray<TargetRef> | null,
): ReadonlyArray<TargetRef> | undefined => {
  if (runTargets === null) return undefined
  const own: ReadonlyArray<TargetRef> =
    session.workspace === null
      ? []
      : [
          ...(session.worktree === null
            ? []
            : [
                { kind: WORKTREE_KIND, id: worktreeId(session.workspace, session.worktree.branch) },
              ]),
          { kind: WORKSPACE_KIND, id: session.workspace },
        ]
  const seen = new Set<string>()
  return [...runTargets, ...own].filter((ref) => {
    const key = JSON.stringify([ref.kind, ref.id])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
