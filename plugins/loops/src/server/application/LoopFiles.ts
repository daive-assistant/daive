import { type ActionDef, issueOf, literal, Refused } from "@daive/sdk/contracts"
import { type AuthoredFolder, makeAuthoredFiles } from "@daive/sdk/server"
import { Context, Effect, Layer, Semaphore, Stream } from "effect"
import { LoopsMessages } from "../../messages.ts"
import {
  DOCUMENT_VERSION,
  documentIssues,
  inputsOf,
  LoopDocument,
  NAME_PATTERN,
  nameFor,
  UNNAMED,
} from "../../shared/document.ts"
import type { LoopEntry } from "../../shared/rpcs.ts"

const t = LoopsMessages.text

/** What the folder holds, as entries, by name: a file that cannot be an action says why. Pure. */
export const entriesOf = (folder: AuthoredFolder<LoopDocument>): ReadonlyArray<LoopEntry> =>
  [
    ...folder.files.map(
      (one): LoopEntry => ({
        name: one.id,
        document: one.value,
        issues: [
          ...(NAME_PATTERN.test(one.id) && one.id !== UNNAMED
            ? []
            : [issueOf(t("issue.fileName", { name: one.id }))]),
          ...documentIssues(one.value),
        ],
        digest: one.digest,
        file: one.file,
      }),
    ),
    ...folder.unreadable.map(
      (one): LoopEntry => ({
        name: one.id,
        document: null,
        issues: [issueOf(t("issue.unreadable", { reason: one.reason }))],
        digest: "",
        file: one.file,
      }),
    ),
  ].toSorted((a, b) => a.name.localeCompare(b.name))

/**
 * The action of a loop I keep: `unnamed`'s, under its name and label, its values the defaults of
 * the inputs; `null` for one that cannot run. Pure.
 */
export const defOf = (unnamed: ActionDef, entry: LoopEntry): ActionDef | null => {
  const { document } = entry
  if (document === null || entry.issues.length > 0) return null
  const values = inputsOf(document)
  return {
    ...unnamed,
    name: entry.name,
    label: literal(document.label.trim()),
    description: literal(document.goal.trim().split("\n")[0] ?? ""),
    inputs: unnamed.inputs.map(({ default: _default, ...spec }) => {
      const value = values[spec.name] ?? null
      return value === null ? spec : { ...spec, default: value }
    }),
    ...(document.workspaces === undefined ? {} : { workspaces: document.workspaces }),
  }
}

/**
 * The loops I keep, one JSON file each in the plugin's authored folder (`<project>/loops/<name>.json`,
 * in git with the project): the file is the truth. Read at start and again on every change of the
 * folder (an edit by hand, a `git pull`); one that does not read is never written over.
 */
export class LoopFiles extends Context.Service<
  LoopFiles,
  {
    /** Every file, by name, at once and then on every change. */
    readonly entries: Stream.Stream<ReadonlyArray<LoopEntry>>
    /** The folder of the files (it may not exist yet). */
    readonly folder: string
    /** Every file, as the disk says it now. */
    readonly current: Effect.Effect<ReadonlyArray<LoopEntry>>
    /** Writes `document` (`SaveLoop`): a new file with `name: null`, else over the one read as `base`. */
    readonly save: (
      name: string | null,
      document: LoopDocument,
      base: string | null,
    ) => Effect.Effect<LoopEntry, Refused>
    /** Deletes the file `name`, read as `base`. */
    readonly remove: (name: string, base: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-loops/LoopFiles") {
  static readonly layer = Layer.effect(
    LoopFiles,
    Effect.gen(function* () {
      const authored = yield* makeAuthoredFiles({ schema: LoopDocument, version: DOCUMENT_VERSION })
      // The digest is compared and the file written under one lock: two saves never both pass.
      const lock = yield* Semaphore.make(1)

      /** The file `name` as it is now, refused unless it is there and as I read it. */
      const asRead = (name: string, base: string | null) =>
        Effect.gen(function* () {
          const now = entriesOf(yield* authored.current).find((one) => one.name === name)
          if (now === undefined) {
            return yield* new Refused({ message: t("refused.unknown", { name }) })
          }
          if (now.digest !== base) return yield* new Refused({ message: t("refused.changed") })
        })

      const written = <A>(effect: Effect.Effect<A, { readonly detail: string }>) =>
        effect.pipe(
          Effect.mapError(
            ({ detail }) => new Refused({ message: t("refused.write", { reason: detail }) }),
          ),
        )

      const save = Effect.fn("loops.LoopFiles.save")(function* (
        name: string | null,
        document: LoopDocument,
        base: string | null,
      ) {
        const issues = documentIssues(document)
        const [first] = issues
        if (first !== undefined) {
          return yield* new Refused({ message: t("refused.issues"), issues })
        }
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            if (name !== null) yield* asRead(name, base)
            const taken = new Set(entriesOf(yield* authored.current).map((one) => one.name))
            const id = name ?? nameFor(document.label, taken)
            const file = yield* written(authored.write(id, document))
            return { name: id, document, issues: [], digest: file.digest, file: file.file }
          }),
        )
      })

      const remove = Effect.fn("loops.LoopFiles.remove")(function* (name: string, base: string) {
        yield* lock.withPermits(1)(
          Effect.andThen(asRead(name, base), written(authored.remove(name))),
        )
      })

      return LoopFiles.of({
        entries: authored.changes.pipe(Stream.map(entriesOf)),
        folder: authored.folder,
        current: Effect.map(authored.current, entriesOf),
        save,
        remove,
      })
    }),
  )
}
