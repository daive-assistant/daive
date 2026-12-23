import { Refused } from "@daive/sdk/contracts"
import { type FileTooNew, PluginContext, PluginFiles } from "@daive/sdk/server"
import { Effect, FileSystem, Path, Schema, type Scope, Stream } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import { NoteDraft, type NoteInput, type NoteSent } from "../../shared/index.ts"
import type { Follows } from "./follows.ts"
import type { Writer } from "./writer.ts"

/**
 * My notes, until Notion has them: a draft per note, `notes/<id>.json` of the plugin's data,
 * written at each keystroke, erased once the note is known to be in Notion. One that was being
 * sent when Daive stopped comes back `uncertain`.
 */

/** The file of the draft `id` (`NoteId`: never a path). */
export const noteFile = (id: string): string => `notes/${id}.json`

export const NoteFile = Schema.Struct({
  version: Schema.Literal(1),
  draft: Schema.NullOr(NoteDraft),
})
export type NoteFile = typeof NoteFile.Type

export const NO_NOTE: NoteFile = { version: 1, draft: null }

export interface Notes {
  /** Latest first. */
  readonly drafts: () => ReadonlyArray<NoteDraft>
  readonly save: (input: NoteInput) => Effect.Effect<NoteDraft, Refused>
  /**
   * Sends the draft `id` through the writer, once: its first line the title, the rest its text as
   * I wrote it, and a line about what it links. Sent, the draft goes; not reached or refused, it
   * stays `kept` and this is refused with why; without a sure answer, it is `uncertain`, and leaves
   * again only with `again`.
   */
  readonly send: (id: string, again: boolean) => Effect.Effect<NoteSent, Refused>
  readonly drop: (id: string) => Effect.Effect<void>
  /** At once, then after each change of the drafts. */
  readonly changes: Stream.Stream<void>
}

export const makeNotes = (_input: {
  readonly follows: Follows
  readonly writer: Writer
}): Effect.Effect<
  Notes,
  FileTooNew,
  PluginFiles | PluginContext | FileSystem.FileSystem | Path.Path | Scope.Scope
> =>
  Effect.gen(function* () {
    yield* PluginFiles
    yield* PluginContext
    yield* FileSystem.FileSystem
    yield* Path.Path
    const refused = Effect.fail(new Refused({ message: M.text("note.refused.failed") }))
    return {
      drafts: () => [],
      save: () => refused,
      send: () => refused,
      drop: () => Effect.void,
      changes: Stream.concat(Stream.make(undefined), Stream.never),
    }
  })
