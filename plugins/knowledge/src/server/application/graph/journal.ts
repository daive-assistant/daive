import { type PluginContext as Context, PluginContext, PluginFiles } from "@daive/sdk/server"
import { Effect, FileSystem, Path, Ref } from "effect"
import type { Batch, Rename } from "../../../shared/index.ts"
import { KeptBatch } from "../../domain/batch.ts"
import type { UndoPlan } from "../../domain/undo.ts"

/** The latest writes kept: an older one can no longer be undone, and its file goes. */
export const BATCHES_KEPT = 200

const FOLDER = "batches"
const nameOf = (id: string) => `${FOLDER}/${id}.json`

/**
 * What each write changed, one file a write (`batches/<id>.json` of the plugin's data, version 1,
 * mode `0600`: they hold what the base says), so that it can be undone after a restart. They stay
 * on this machine: a write made from another is undone there.
 */
export interface Journal {
  /** The writes made at `place`, the newest first. */
  readonly at: (place: string) => Effect.Effect<ReadonlyArray<KeptBatch>>
  /** Keeps a write, before it is sent: one whose answer never came can be undone too. */
  readonly keep: (kept: KeptBatch) => Effect.Effect<void>
  /** Forgets a write that was not made. */
  readonly drop: (id: string) => Effect.Effect<void>
  /** Keeps of a write what its undo left: nothing, and it is undone. */
  readonly undone: (batch: Batch, left: UndoPlan["left"]) => Effect.Effect<void>
  /** The types and relations of the writes at `place` take their new names, as the base's did. */
  readonly rename: (place: string, renames: ReadonlyArray<Rename>) => Effect.Effect<void>
}

const EMPTY = (id: string): KeptBatch => ({
  version: 1,
  place: "",
  batch: {
    id,
    at: 0,
    by: "me",
    session: null,
    source: null,
    added: 0,
    changed: 0,
    removed: 0,
    titles: [],
    undone: true,
  },
  things: [],
  relations: [],
})

const renamed = (kept: KeptBatch, renames: ReadonlyArray<Rename>): KeptBatch => {
  const nameNow = (what: Rename["what"], name: string) =>
    renames.find((one) => one.what === what && one.from === name)?.to ?? name
  const side = <S extends { readonly type: string }>(one: S | null): S | null =>
    one === null ? null : { ...one, type: nameNow("type", one.type) }
  return {
    ...kept,
    things: kept.things.map((one) => ({
      ...one,
      before: side(one.before),
      after: side(one.after),
    })),
    relations: kept.relations.map((one) => ({ ...one, name: nameNow("relation", one.name) })),
  }
}

export const makeJournal: Effect.Effect<
  Journal,
  never,
  Context | PluginFiles | FileSystem.FileSystem | Path.Path
> = Effect.gen(function* () {
  const files = yield* PluginFiles
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { dataDirectory } = yield* PluginContext

  const fileOf = (id: string) =>
    files
      .file(nameOf(id), { schema: KeptBatch, version: 1, empty: EMPTY(id), mode: 0o600 })
      .pipe(Effect.orDie)

  /** The newest first. Read at the first use, not at start, so that a sandbox's seed can write before. */
  const opened = yield* Effect.cached(
    Effect.gen(function* () {
      const there = yield* fs
        .readDirectory(path.join(dataDirectory, FOLDER))
        .pipe(Effect.orElseSucceed(() => []))
      // One that does not read is set aside by the files themselves, and has nothing to undo.
      const read = yield* Effect.forEach(
        there.filter((name) => /^[\w-]+\.json$/.test(name)),
        (name) => Effect.flatMap(fileOf(name.slice(0, -".json".length)), (file) => file.read),
        { concurrency: 8 },
      )
      return yield* Ref.make<ReadonlyArray<KeptBatch>>(
        read.filter(({ place }) => place !== "").toSorted((a, b) => b.batch.at - a.batch.at),
      )
    }),
  )
  const all = Effect.flatMap(opened, Ref.get)
  const update = (f: (all: ReadonlyArray<KeptBatch>) => ReadonlyArray<KeptBatch>) =>
    Effect.flatMap(opened, Ref.updateAndGet(f))

  const change = (kept: KeptBatch) =>
    Effect.gen(function* () {
      yield* (yield* fileOf(kept.batch.id)).write(kept)
      yield* update((before) => before.map((one) => (one.batch.id === kept.batch.id ? kept : one)))
    })
  const drop = (id: string) =>
    Effect.andThen(
      files.remove(nameOf(id)),
      update((before) => before.filter((one) => one.batch.id !== id)),
    )

  return {
    at: (place) => Effect.map(all, (kept) => kept.filter((one) => one.place === place)),
    keep: (kept) =>
      Effect.gen(function* () {
        // The others first: once read, the folder is not looked at again.
        yield* opened
        yield* (yield* fileOf(kept.batch.id)).write(kept)
        const now = yield* update((before) => [kept, ...before])
        yield* Effect.forEach(now.slice(BATCHES_KEPT), (one) => drop(one.batch.id), {
          discard: true,
        })
      }),
    drop,
    undone: (batch, left) =>
      Effect.gen(function* () {
        const kept = (yield* all).find((one) => one.batch.id === batch.id)
        const undone = left.things.length + left.relations.length === 0
        if (kept !== undefined) yield* change({ ...kept, ...left, batch: { ...batch, undone } })
      }),
    rename: (place, renames) =>
      Effect.gen(function* () {
        const there = (yield* all).filter((one) => one.place === place)
        yield* Effect.forEach(there, (one) => change(renamed(one, renames)), { discard: true })
      }),
  }
})
