import {
  CORE_SOURCE,
  type DraftFile,
  type DraftSummary,
  fingerprint,
  type Refused,
  readSpaceDraft,
  SPACE_AUTHOR_KIND,
  type SpaceDraftDocument,
  type SpaceDraftEntry,
  type SpaceDraftState,
  SpacesMessages,
  spaceDraftText,
  spaceRoute,
} from "@daive/sdk/contracts"
import { type Drafts, draftsOf } from "@daive/sdk/server"
import { Context, Effect, Layer, Path, Result, Stream } from "effect"
import { Home } from "../../platform/index.ts"
import type { KeptSpace } from "../domain/spacesFile.ts"

/** The file of a space in its draft's folder. */
export const SPACE_DRAFT_FILE = "space.json"

/** The folder of the drafts in the home (never in git, as the spaces). */
const DRAFTS_FOLDER = "space-drafts"

const textIn = (files: ReadonlyArray<DraftFile>) =>
  files.find((one) => one.path === SPACE_DRAFT_FILE)?.content ?? ""

const wordsOf = (files: ReadonlyArray<DraftFile>) => {
  const read = Result.getOrNull(readSpaceDraft(textIn(files)))
  return {
    title: read?.name.trim() || read?.follows[0]?.label || null,
    detail: read?.note.trim() || null,
  }
}

/**
 * The spaces I am making: a folder each in the home, holding `space.json`, made by my first change
 * of a new space or my first message to Claude about it, gone once the space is made.
 */
export class SpaceDrafts extends Context.Service<
  SpaceDrafts,
  {
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    /** Makes the draft `id`, or gives the one already there as it is. */
    readonly create: (
      id: string,
      document: SpaceDraftDocument,
    ) => Effect.Effect<SpaceDraftEntry, Refused>
    readonly watch: (id: string) => Stream.Stream<SpaceDraftState, Refused>
    readonly write: (
      id: string,
      document: SpaceDraftDocument,
      base: string | null,
    ) => Effect.Effect<SpaceDraftEntry, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
    /** `make` makes the space of the draft `id`, which then goes; its author's sessions follow. */
    readonly promote: <A extends { readonly space: KeptSpace }>(
      id: string,
      make: Effect.Effect<A, Refused>,
    ) => Effect.Effect<A, Refused>
    /** The draft's file, read now. */
    readonly entry: (id: string) => Effect.Effect<SpaceDraftEntry, Refused>
    readonly folderOf: Drafts["folderOf"]
  }
>()("@daive/core/server/spaces/SpaceDrafts") {
  static readonly layer = Layer.effect(
    SpaceDrafts,
    Effect.gen(function* () {
      const path = yield* Path.Path
      const home = yield* Home
      const drafts = yield* draftsOf(CORE_SOURCE, {
        root: path.join(home.directory, DRAFTS_FOLDER),
        authorKind: SPACE_AUTHOR_KIND,
        summaryOf: wordsOf,
        follows: (file) => file === SPACE_DRAFT_FILE,
      })

      const entryIn = (folder: string, files: ReadonlyArray<DraftFile>): SpaceDraftEntry => {
        const text = textIn(files)
        const read = readSpaceDraft(text)
        return {
          document: Result.getOrNull(read),
          problem: Result.isFailure(read)
            ? SpacesMessages.text("draft.unreadable", { reason: read.failure.message })
            : null,
          digest: fingerprint(text),
          file: path.join(folder, SPACE_DRAFT_FILE),
        }
      }
      const entry = Effect.fn("spaces.SpaceDrafts.entry")(function* (id: string) {
        const read = yield* drafts.read(id)
        return entryIn(read.folder, read.files)
      })

      return SpaceDrafts.of({
        changes: drafts.changes,
        folderOf: Effect.fn("spaces.SpaceDrafts.folderOf")(function* (id) {
          return yield* drafts.folderOf(id)
        }),
        entry,
        create: Effect.fn("spaces.SpaceDrafts.create")(function* (id, document) {
          const files = [{ path: SPACE_DRAFT_FILE, content: spaceDraftText(document) }]
          const made = yield* drafts.create({ id, files })
          return entryIn(made.folder, made.files)
        }),
        watch: (id) =>
          Stream.map(
            drafts.watch(id),
            (event): SpaceDraftState =>
              event._tag === "Gone"
                ? { _tag: "Gone", savedAs: event.savedAs }
                : { _tag: "Draft", id, entry: entryIn(event.folder, event.files) },
          ),
        write: Effect.fn("spaces.SpaceDrafts.write")(function* (id, document, base) {
          yield* drafts.write(id, SPACE_DRAFT_FILE, spaceDraftText(document), base)
          return yield* entry(id)
        }),
        discard: Effect.fn("spaces.SpaceDrafts.discard")(function* (id) {
          yield* drafts.discard(id)
        }),
        promote: <A extends { readonly space: KeptSpace }>(
          id: string,
          make: Effect.Effect<A, Refused>,
        ) =>
          drafts
            .promote(id, () =>
              Effect.gen(function* () {
                const made = yield* make
                return {
                  made,
                  savedAs: made.space.id,
                  cwd: yield* home.folder(`spaces/${made.space.id}`),
                  label: made.space.id,
                  href: spaceRoute(made.space.id),
                }
              }),
            )
            .pipe(
              Effect.map(({ made }) => made),
              Effect.withSpan("spaces.SpaceDrafts.promote"),
            ),
      })
    }),
  )
}
