import { Refused, type Text } from "@daive/sdk/contracts"
import { type FileTooNew, type JsonFile, PluginContext, PluginFiles } from "@daive/sdk/server"
import {
  Clock,
  Effect,
  Equal,
  Fiber,
  FileSystem,
  Path,
  Schema,
  type Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { NotionMessages as M } from "../../messages.ts"
import { NoteDraft, NoteId, type NoteInput, type NoteSent } from "../../shared/index.ts"
import { aboutLine } from "../domain/places.ts"
import type { Follows } from "./follows.ts"
import type { WriteFailed, Writer } from "./writer.ts"

/**
 * My notes, until Notion has them: a draft per note, `notes/<id>.json` of the plugin's data,
 * written at each keystroke, erased once the note is known to be in Notion. One that was being
 * sent when Daive stopped comes back `uncertain`.
 *
 * A note leaves on my gesture alone, `SendNote`: it needs a database chosen for my notes, and not
 * `allowWrites`, which is about what Claude proposes.
 */

/** The file of the draft `id` (`NoteId`: never a path). */
export const noteFile = (id: string): string => `notes/${id}.json`

export const NoteFile = Schema.Struct({
  version: Schema.Literal(1),
  draft: Schema.NullOr(NoteDraft),
})
export type NoteFile = typeof NoteFile.Type

export const NO_NOTE: NoteFile = { version: 1, draft: null }

const SPEC = { schema: NoteFile, version: 1, empty: NO_NOTE, mode: 0o600 } as const

export interface Notes {
  /** Latest first. */
  readonly drafts: () => ReadonlyArray<NoteDraft>
  /** Refused for a note on its way, sent or deleted: a late keystroke never brings one back. */
  readonly save: (input: NoteInput) => Effect.Effect<NoteDraft, Refused>
  /**
   * Sends the draft `id` through the writer, once: its first line the title, the rest its text as
   * I wrote it, and a line about what it links. Sent, the draft goes; not reached or refused, it
   * stays as it was and this is refused with why; without a sure answer, it is `uncertain`, and
   * leaves again only with `again`.
   */
  readonly send: (id: string, again: boolean) => Effect.Effect<NoteSent, Refused>
  readonly drop: (id: string) => Effect.Effect<void>
  /** At once, then after each change of the drafts. */
  readonly changes: Stream.Stream<void>
}

const refused = (message: Text) => new Refused({ message })

/** What a note is in Notion; `null` when nothing is written. */
const pageOfNote = ({ text, about, link }: NoteDraft) => {
  const lines = text.split(/\r?\n/)
  const first = lines.findIndex((line) => line.trim() !== "")
  if (first === -1) return null
  const rest = lines
    .slice(first + 1)
    .join("\n")
    .trim()
  const line = link && about !== null ? aboutLine(about) : ""
  return {
    title: (lines[first] ?? "").trim(),
    text: [rest, line].filter((part) => part !== "").join("\n\n"),
  }
}

/** Why a note did not leave, to me. */
const whyNot = (failed: WriteFailed): Text => {
  if (failed.outcome === "unreachable") return M.text("note.refused.unreachable")
  return Equal.equals(failed.message, M.text("write.failed"))
    ? M.text("note.refused.failed")
    : failed.message
}

export const makeNotes = (input: {
  readonly follows: Follows
  readonly writer: Writer
}): Effect.Effect<
  Notes,
  FileTooNew,
  PluginFiles | PluginContext | FileSystem.FileSystem | Path.Path | Scope.Scope
> =>
  Effect.gen(function* () {
    const { follows, writer } = input
    const files = yield* PluginFiles
    const { dataDirectory } = yield* PluginContext
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const scope = yield* Effect.scope
    const isId = Schema.is(NoteId)

    const held = yield* SubscriptionRef.make<ReadonlyMap<string, NoteDraft>>(new Map())
    /** The notes sent or deleted since Daive started. */
    const gone = new Set<string>()
    // One change of the drafts at a time; never held while Notion is asked.
    const lock = yield* Semaphore.make(1)

    const draftOf = (id: string) => SubscriptionRef.getUnsafe(held).get(id)

    const put = (file: JsonFile<NoteFile>, draft: NoteDraft) =>
      Effect.gen(function* () {
        yield* file.write({ version: 1, draft })
        yield* SubscriptionRef.update(held, (all) => new Map(all).set(draft.id, draft))
      })

    const erase = (id: string) =>
      Effect.gen(function* () {
        gone.add(id)
        yield* files.remove(noteFile(id))
        yield* SubscriptionRef.update(
          held,
          (all) => new Map([...all].filter(([one]) => one !== id)),
        )
      })

    const names = yield* fs
      .readDirectory(path.join(dataDirectory, "notes"))
      .pipe(Effect.orElseSucceed(() => []))
    for (const name of names) {
      const id = name.endsWith(".json") ? name.slice(0, -".json".length) : ""
      if (!isId(id)) continue
      const file = yield* files.file(noteFile(id), SPEC)
      const { draft } = yield* file.read
      if (draft === null || draft.id !== id) continue
      // Cut while it was leaving: nobody knows whether Notion has it.
      yield* draft.state === "sending"
        ? put(file, { ...draft, state: "uncertain" })
        : SubscriptionRef.update(held, (all) => new Map(all).set(id, draft))
    }

    /** The file of a draft: one of a later Daive is never written over. */
    const fileOf = (id: string) =>
      Effect.mapError(files.file(noteFile(id), SPEC), () => refused(M.text("note.refused.missing")))

    const save = Effect.fn("notion.Notes.save")(function* (note: NoteInput) {
      const saving = Effect.gen(function* () {
        const before = draftOf(note.id)
        if (gone.has(note.id)) return yield* refused(M.text("note.refused.missing"))
        if (before?.state === "sending") return yield* refused(M.text("note.refused.sending"))
        const draft: NoteDraft = {
          id: note.id,
          text: note.text,
          about: note.about,
          link: note.link,
          // Written again, one that may be in Notion still may be.
          state: before?.state ?? "kept",
          savedAt: yield* Clock.currentTimeMillis,
        }
        yield* put(yield* fileOf(note.id), draft)
        return draft
      })
      return yield* lock.withPermit(saving)
    })

    /** The draft `id`, back to `state` once it did not surely leave; nothing if I deleted it. */
    const back = (id: string, state: NoteDraft["state"]) =>
      lock.withPermit(
        Effect.gen(function* () {
          const draft = draftOf(id)
          if (draft !== undefined) yield* put(yield* fileOf(id), { ...draft, state })
        }),
      )

    const uncertain = (source: string) =>
      Effect.map(writer.lookAt(source), (look): NoteSent => ({ _tag: "Uncertain", look }))

    const sending = (id: string, again: boolean) =>
      Effect.gen(function* () {
        // Marked on the disk before it leaves: a Daive that stops then never sends it by itself.
        const leaving = yield* lock.withPermit(
          Effect.gen(function* () {
            const draft = draftOf(id)
            if (draft === undefined) return yield* refused(M.text("note.refused.missing"))
            if (draft.state === "sending") return yield* refused(M.text("note.refused.sending"))
            const source = follows.notes()?.what.source
            if (source === undefined) return yield* refused(M.text("write.noNotes"))
            if (draft.state === "uncertain" && !again) return { source, page: null, draft }
            const page = pageOfNote(draft)
            if (page === null) return yield* refused(M.text("note.refused.empty"))
            yield* put(yield* fileOf(id), { ...draft, state: "sending" })
            return { source, page, draft }
          }),
        )
        const { source, page, draft } = leaving
        if (page === null) return yield* uncertain(source)
        return yield* writer
          .create({
            parent: { _tag: "Source", source },
            ...page,
            properties: {},
            quiet: true,
            as: "note",
          })
          .pipe(
            Effect.matchEffect({
              onSuccess: ({ id: created, url }) =>
                Effect.as(lock.withPermit(erase(id)), {
                  _tag: "Sent",
                  page: created,
                  url,
                } satisfies NoteSent),
              onFailure: (failed) =>
                failed.outcome === "unknown"
                  ? Effect.andThen(back(id, "uncertain"), uncertain(source))
                  : Effect.andThen(back(id, draft.state), refused(whyNot(failed))),
            }),
          )
      })

    return {
      drafts: () =>
        [...SubscriptionRef.getUnsafe(held).values()].toSorted((a, b) => b.savedAt - a.savedAt),
      save,
      // It ends as it must even when the page that asked is closed.
      send: Effect.fn("notion.Notes.send")(function* (id, again) {
        return yield* Fiber.join(yield* Effect.forkIn(sending(id, again), scope))
      }),
      drop: Effect.fn("notion.Notes.drop")((id) => lock.withPermit(erase(id))),
      changes: Stream.map(SubscriptionRef.changes(held), () => undefined),
    } satisfies Notes
  })
