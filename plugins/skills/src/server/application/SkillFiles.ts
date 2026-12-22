import { type Issue, issueOf, Refused, type Text } from "@daive/sdk/contracts"
import { writeAtomically } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path, Semaphore } from "effect"
import { SkillsMessages } from "../../messages.ts"
import { isBlocking, isNewSkillName, skillIssues } from "../../shared/rules.ts"
import {
  SKILL_FILE,
  type SkillDetail,
  type SkillDraft,
  type SkillFileContent,
  type SkillPlace,
} from "../../shared/skill.ts"
import { digestOf } from "../domain/digest.ts"
import { hooksError, rawText, readSkill, writeSkill } from "../domain/frontmatter.ts"
import { isSafeRelative, looksBinary, TEXT_MAX } from "../domain/paths.ts"
import { isInside } from "../domain/summary.ts"
import { findIndexed, type Indexed, rootOfPlace, SkillIndex } from "./SkillIndex.ts"

/** The text a save of `draft` writes over `original`. */
export const textOfDraft = (original: string | null, draft: SkillDraft): string =>
  draft._tag === "Raw" ? rawText(draft.text) : writeSkill(original, draft.fields, draft.body)

const refused = (message: Text, issues?: ReadonlyArray<Issue>) =>
  new Refused({ message, ...(issues === undefined ? {} : { issues }) })

/**
 * Reading and writing a skill's files: only inside the folders the index reads, only
 * where the index says a skill is writable, never through a link below a skill's own folder.
 */
export class SkillFiles extends Context.Service<
  SkillFiles,
  {
    readonly read: (place: SkillPlace, folder: string) => Effect.Effect<SkillDetail, Refused>
    readonly preview: (
      original: string | null,
      draft: SkillDraft,
    ) => Effect.Effect<{ readonly text: string; readonly hooksError: string | null }>
    /**
     * Writes `draft` over the skill `previous` of `place`; another folder renames it. `base` is the
     * digest the editor read: refused when the file changed since.
     */
    readonly save: (input: {
      readonly place: SkillPlace
      readonly previous: string
      readonly draft: SkillDraft
      readonly base: string
    }) => Effect.Effect<SkillDetail, Refused>
    /**
     * Deletes a skill I may write, its folder with it; of one whose folder is a link, the link
     * alone. `base` is the digest of its `SKILL.md` as I saw it: refused when it changed since.
     */
    readonly remove: (
      place: SkillPlace,
      folder: string,
      base: string,
    ) => Effect.Effect<void, Refused>
    readonly readFile: (
      place: SkillPlace,
      folder: string,
      relative: string,
    ) => Effect.Effect<SkillFileContent, Refused>
    /**
     * Where a new skill `draft` goes in `place` (its folder there), refused as a save of a new
     * skill would be: a read-only place, a name Claude Code refuses, a folder taken.
     */
    readonly targetOfNew: (place: SkillPlace, draft: SkillDraft) => Effect.Effect<string, Refused>
    readonly saveFile: (input: {
      readonly place: SkillPlace
      readonly folder: string
      readonly path: string
      readonly text: string
      readonly base: string | null
    }) => Effect.Effect<{ readonly digest: string }, Refused>
  }
>()("@daive/plugin-skills/SkillFiles") {
  static readonly layer = Layer.effect(
    SkillFiles,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const index = yield* SkillIndex
      const lock = yield* Semaphore.make(1)

      const notFound = refused(SkillsMessages.text("refused.notFound"))

      /** The skill as the index holds it, read again once when it is not there yet. */
      const find = (place: SkillPlace, folder: string) =>
        Effect.gen(function* () {
          const now = findIndexed(yield* index.current, place, folder)
          if (now !== undefined) return now
          const again = findIndexed(yield* index.refresh, place, folder)
          if (again === undefined) return yield* notFound
          return again
        })

      const write = (file: string, text: string, mode?: number) =>
        writeAtomically(file, text, mode === undefined ? undefined : { mode }).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.mapError(
            (cause) =>
              new Refused({
                message: SkillsMessages.text("refused.write", { reason: cause.message }),
              }),
          ),
        )

      const detailOf = (indexed: Indexed) =>
        Effect.gen(function* () {
          const text = yield* index.readText(indexed.root, indexed.directory)
          const read = readSkill(text)
          const { files, more } = yield* index.filesOf(indexed.directory)
          return {
            summary: indexed.summary,
            text,
            state: read.state,
            yamlError: read.yamlError,
            fields: read.fields,
            unknown: read.unknown,
            body: read.body,
            files,
            moreFiles: more,
            digest: digestOf(text),
          } satisfies SkillDetail
        })

      const read = (place: SkillPlace, folder: string) =>
        Effect.flatMap(find(place, folder), detailOf)

      const preview = (original: string | null, draft: SkillDraft) =>
        Effect.sync(() => ({
          text: textOfDraft(original, draft),
          hooksError:
            draft._tag === "Form" && draft.fields.hooks !== null
              ? hooksError(draft.fields.hooks)
              : null,
        }))

      /** Why Claude Code would refuse `draft` in `folder`, as issues by field. */
      const blockingOf = (place: SkillPlace, draft: SkillDraft): Array<Issue> => {
        if (draft._tag === "Raw") return []
        const issues = skillIssues({
          place,
          folderName: draft.folder,
          synced: false,
          fields: draft.fields,
          body: draft.body,
        }).filter(isBlocking)
        const hooks = draft.fields.hooks === null ? null : hooksError(draft.fields.hooks)
        if (hooks !== null) {
          issues.push(
            issueOf(SkillsMessages.text("issue.invalidHooks", { reason: hooks }), "hooks"),
          )
        }
        return issues
      }

      /** The real folder of a skill, which a written file must stay inside. */
      const realFolder = (indexed: Indexed) =>
        fs.realPath(indexed.directory).pipe(Effect.mapError(() => notFound))

      /** `relative` under the skill's folder, refused when it would leave it. */
      const fileIn = (indexed: Indexed, relative: string) =>
        Effect.gen(function* () {
          if (!isSafeRelative(relative)) {
            return yield* new Refused({
              message: SkillsMessages.text("refused.path", { path: relative }),
            })
          }
          const folder = yield* realFolder(indexed)
          const file = path.join(folder, ...relative.split("/"))
          // Each existing segment must be a plain folder or file: no link below a skill's folder.
          let at = folder
          for (const segment of relative.split("/")) {
            at = path.join(at, segment)
            const info = yield* Effect.option(fs.lstat(at))
            if (info._tag === "None") break
            if (info.value.type === "SymbolicLink") {
              return yield* new Refused({
                message: SkillsMessages.text("refused.path", { path: relative }),
              })
            }
          }
          if (!isInside(file, folder)) {
            return yield* new Refused({
              message: SkillsMessages.text("refused.path", { path: relative }),
            })
          }
          return file
        })

      const writable = (indexed: Indexed) =>
        indexed.summary.writable
          ? Effect.void
          : Effect.fail(
              new Refused({
                message: indexed.summary.readOnly ?? SkillsMessages.text("refused.readOnly"),
              }),
            )

      /** The folder `draft` is saved to in `place`, checked; `previous` is the folder it had. */
      const placeOf = (place: SkillPlace, draft: SkillDraft, previous: string | null) =>
        Effect.gen(function* () {
          if (place._tag === "Plugin") {
            return yield* refused(SkillsMessages.text("refused.readOnly"))
          }
          const snapshot = yield* index.refresh
          const root = rootOfPlace(snapshot, place)
          if (root === undefined) return yield* refused(SkillsMessages.text("refused.noPlace"))
          if (root.readOnly !== null) return yield* refused(root.readOnly)
          const blocking = blockingOf(place, draft)
          if (blocking.length > 0)
            return yield* refused(SkillsMessages.text("refused.invalid"), blocking)
          const renamed = previous === null || previous !== draft.folder
          if (renamed && !isNewSkillName(draft.folder)) {
            return yield* refused(SkillsMessages.text("refused.invalid"), [
              issueOf(SkillsMessages.text("issue.folderName", { folder: draft.folder }), "name"),
            ])
          }
          const target = path.join(root.root, draft.folder)
          if (renamed && (yield* fs.exists(target).pipe(Effect.orElseSucceed(() => true)))) {
            return yield* refused(SkillsMessages.text("refused.invalid"), [
              issueOf(SkillsMessages.text("issue.folderTaken", { folder: draft.folder }), "name"),
            ])
          }
          return { snapshot, target }
        })

      const save = (input: {
        readonly place: SkillPlace
        readonly previous: string
        readonly draft: SkillDraft
        readonly base: string
      }) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const { place, previous, draft } = input
            const { snapshot, target } = yield* placeOf(place, draft, previous)
            const before = findIndexed(snapshot, place, previous)
            if (before === undefined) return yield* notFound
            yield* writable(before)
            const current = yield* index.readText(before.root, before.directory)
            if (digestOf(current) !== input.base) {
              return yield* refused(SkillsMessages.text("refused.changed"))
            }
            yield* write(path.join(before.directory, SKILL_FILE), textOfDraft(current, draft))
            if (previous !== draft.folder) {
              yield* fs.rename(before.entry, target).pipe(
                Effect.mapError(
                  (cause) =>
                    new Refused({
                      message: SkillsMessages.text("refused.write", { reason: cause.message }),
                    }),
                ),
              )
            }
            const after = findIndexed(yield* index.refresh, place, draft.folder)
            if (after === undefined) return yield* notFound
            return yield* detailOf(after)
          }),
        )

      const remove = (place: SkillPlace, folder: string, base: string) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const indexed = findIndexed(yield* index.refresh, place, folder)
            if (indexed === undefined) return yield* notFound
            yield* writable(indexed)
            const now = yield* index.readText(indexed.root, indexed.directory)
            if (digestOf(now) !== base) {
              return yield* refused(SkillsMessages.text("refused.changed"))
            }
            // Of a skill whose folder is a link, the link alone: `rm` follows none.
            yield* fs
              .remove(indexed.entry, { recursive: indexed.summary.linkTarget === null })
              .pipe(
                Effect.mapError(
                  (cause) =>
                    new Refused({
                      message: SkillsMessages.text("refused.delete", { reason: cause.message }),
                    }),
                ),
              )
            yield* index.refresh
          }),
        )

      const readFile = (place: SkillPlace, folder: string, relative: string) =>
        Effect.gen(function* () {
          const indexed = yield* find(place, folder)
          const file = yield* fileIn(indexed, relative)
          const info = yield* fs.stat(file).pipe(
            Effect.mapError(
              () =>
                new Refused({
                  message: SkillsMessages.text("refused.noFile", { path: relative }),
                }),
            ),
          )
          if (info.type !== "File") {
            return yield* new Refused({
              message: SkillsMessages.text("refused.noFile", { path: relative }),
            })
          }
          const size = Number(info.size)
          if (size > TEXT_MAX) return { _tag: "TooLarge", size } satisfies SkillFileContent
          const bytes = yield* fs.readFile(file).pipe(
            Effect.mapError(
              (cause) =>
                new Refused({
                  message: SkillsMessages.text("issue.unreadable", { reason: cause.message }),
                }),
            ),
          )
          if (looksBinary(bytes)) return { _tag: "Binary" } satisfies SkillFileContent
          const text = new TextDecoder().decode(bytes)
          return { _tag: "Text", text, digest: digestOf(text) } satisfies SkillFileContent
        })

      const saveFile = (input: {
        readonly place: SkillPlace
        readonly folder: string
        readonly path: string
        readonly text: string
        readonly base: string | null
      }) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            if (input.path === SKILL_FILE) {
              return yield* new Refused({
                message: SkillsMessages.text("refused.path", { path: input.path }),
              })
            }
            const indexed = yield* find(input.place, input.folder)
            yield* writable(indexed)
            const file = yield* fileIn(indexed, input.path)
            const current = yield* fs.readFileString(file).pipe(Effect.orElseSucceed(() => null))
            if (input.base === null && current !== null) {
              return yield* new Refused({
                message: SkillsMessages.text("refused.fileExists", { path: input.path }),
              })
            }
            if (input.base !== null && (current === null || digestOf(current) !== input.base)) {
              return yield* refused(SkillsMessages.text("refused.changed"))
            }
            yield* fs.makeDirectory(path.dirname(file), { recursive: true }).pipe(
              Effect.mapError(
                (cause) =>
                  new Refused({
                    message: SkillsMessages.text("refused.write", { reason: cause.message }),
                  }),
              ),
            )
            // A script of the skill stays one: written beside it, the new file would lose its bits.
            const before = yield* Effect.option(fs.stat(file))
            yield* write(
              file,
              input.text,
              before._tag === "Some" ? before.value.mode & 0o777 : undefined,
            )
            yield* index.refresh
            return { digest: digestOf(input.text) }
          }),
        )

      const targetOfNew = (place: SkillPlace, draft: SkillDraft) =>
        Effect.map(placeOf(place, draft, null), (placed) => placed.target)

      return SkillFiles.of({
        read: Effect.fn("skills.SkillFiles.read")(read),
        preview: Effect.fn("skills.SkillFiles.preview")(preview),
        save: Effect.fn("skills.SkillFiles.save")(save),
        remove: Effect.fn("skills.SkillFiles.remove")(remove),
        targetOfNew: Effect.fn("skills.SkillFiles.targetOfNew")(targetOfNew),
        readFile: Effect.fn("skills.SkillFiles.readFile")(readFile),
        saveFile: Effect.fn("skills.SkillFiles.saveFile")(saveFile),
      })
    }),
  )
}
