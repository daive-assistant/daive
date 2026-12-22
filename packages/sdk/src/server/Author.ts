import { Effect } from "effect"
import type { Effort, PermissionMode, Refused } from "../contracts/index.ts"
import { Sessions } from "./Sessions.ts"

/**
 * Claude Code's own tools an author that proposes never uses: it proposes a document through its
 * tools, the person saves it. It reads what its tools give, writes no file, runs nothing.
 */
export const PROPOSING_AUTHOR_DISALLOWED: ReadonlyArray<string> = [
  "Bash",
  "Write",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "WebFetch",
  "WebSearch",
]

/**
 * Claude Code's own tools an author that writes in its folder never uses (`AuthorSpec.writes`): it
 * edits files there, and runs nothing (its plugin's tools check its work) nor fetches.
 */
export const WRITING_AUTHOR_DISALLOWED: ReadonlyArray<string> = ["Bash", "WebFetch", "WebSearch"]

/** The author of a kind of document a plugin's editor makes ("Create with Claude"). */
export interface AuthorSpec {
  /** The origin's `plugin`: the plugin's id. */
  readonly owner: string
  /** The origin's `kind`, and the session's name when the person gives none. */
  readonly kind: string
  /** The origin's `label` of a conversation about a new document. */
  readonly anyLabel: string
  /** Where its sessions run: what it reads goes through its tools anyway. */
  readonly cwd: string
  /**
   * What it reads at the end of Claude Code's system prompt, in English. It carries everything
   * the author needs to know of Daive: an author gets no tool but its own.
   */
  readonly instructions: string | (() => string)
  /**
   * The tools it may use, full names (`toolNameOf(plugin, name)`): the only Daive tools its
   * sessions get (`daiveTools`).
   */
  readonly tools: ReadonlyArray<string>
  /** Its plugin shows its sessions in a panel of their own (`SessionOrigin.panel`). */
  readonly panel?: boolean
  /** Where the interface leads from the session's label (`SessionOrigin.href`). */
  readonly href?: string
  /**
   * `"cwd"`: the document is a file or a folder the person watches being written, so the author
   * edits it itself instead of proposing. Its session runs in `acceptEdits` in `cwd`: an edit
   * there is taken at once, one elsewhere goes to the person's permission prompt; `Bash` and the
   * web stay refused. Without it the author proposes and writes nothing, in the person's default
   * mode.
   */
  readonly writes?: "cwd"
  /**
   * The mode its sessions run in, when its plugin lets the person choose it (a setting): it
   * replaces `acceptEdits` for one that writes in `cwd`, and my default mode for one that proposes.
   */
  readonly permissionMode?: PermissionMode
  /**
   * The model and the effort its sessions start with, when its plugin lets the person choose them
   * (settings); Claude Code's own without them. The person changes them in the conversation.
   */
  readonly model?: string
  readonly effort?: Effort
  /**
   * `false`: the session's name is the person's words alone, without the subject's key after
   * them (a subject whose key says nothing to the person, a draft's).
   */
  readonly subjectInTitle?: false
}

/** What `open` of an author is asked. */
export interface OpenAuthor {
  /** The document the conversation is about (its key), or `null` for a new one. */
  readonly subject: string | null
  /** The session's name, in the person's words, as the web says it. */
  readonly title?: string | undefined
  /** A new conversation: without it, the latest one still held about `subject` is taken up again. */
  readonly fresh?: boolean | undefined
}

/**
 * The sessions of an author ("Create with Claude"): one per document, taken up again while it is
 * held, named in the person's words (or by the kind and the key: the server writes no sentence),
 * which proposes and never writes, or edits its own folder (`writes: "cwd"`).
 */
export const authorSessions = (spec: AuthorSpec) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const labelOf = (subject: string | null) => subject ?? spec.anyLabel
    /**
     * The latest session still held about `subject`, in the author's folder: one opened elsewhere
     * (before its document moved, or by an author of another mode) is not taken up.
     */
    const latest = (subject: string | null) =>
      Effect.map(sessions.list, (all) =>
        all
          .filter(
            (one) =>
              one.origin?.plugin === spec.owner &&
              one.origin.kind === spec.kind &&
              one.origin.label === labelOf(subject) &&
              one.cwd === spec.cwd,
          )
          .toSorted((a, b) => b.updatedAt - a.updatedAt)
          .at(0),
      )
    const create = ({ subject, title }: OpenAuthor) => {
      const given = title?.trim() ?? ""
      const name = given === "" ? spec.kind : given
      return sessions
        .create({
          cwd: spec.cwd,
          title: subject === null || spec.subjectInTitle === false ? name : `${name} · ${subject}`,
          origin: {
            plugin: spec.owner,
            kind: spec.kind,
            label: labelOf(subject),
            ...(spec.href === undefined ? {} : { href: spec.href }),
            ...(spec.panel === true ? { panel: true } : {}),
          },
          // One that proposes takes my mode (Settings › Sessions): it writes nothing in any. One
          // that writes in its folder takes its edits there at once, unless its plugin says a mode.
          ...(spec.permissionMode !== undefined
            ? { permissionMode: spec.permissionMode }
            : spec.writes === "cwd"
              ? { permissionMode: "acceptEdits" as const }
              : {}),
          ...(spec.model === undefined ? {} : { model: spec.model }),
          ...(spec.effort === undefined ? {} : { effort: spec.effort }),
          instructions:
            typeof spec.instructions === "string" ? spec.instructions : spec.instructions(),
          // Its own tools and no other, not even those every session gets (an operation's read).
          daiveTools: [...new Set(spec.tools)],
          disallowedTools: [
            ...(spec.writes === "cwd" ? WRITING_AUTHOR_DISALLOWED : PROPOSING_AUTHOR_DISALLOWED),
          ],
        })
        .pipe(Effect.map((session) => ({ session: session.id })))
    }
    return (input: OpenAuthor): Effect.Effect<{ readonly session: string }, Refused> =>
      (input.fresh === true ? Effect.succeed(undefined) : latest(input.subject)).pipe(
        Effect.flatMap((held) =>
          held === undefined ? create(input) : Effect.succeed({ session: held.id }),
        ),
      )
  })
