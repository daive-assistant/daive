import { type DraftFile, type DraftSummary, Refused } from "@daive/sdk/contracts"
import { type Drafts, draftFileDigest, makeDrafts, PluginContext } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path, Stream } from "effect"
import { SkillsMessages } from "../../messages.ts"
import {
  type DraftSkill,
  draftOriginOf,
  NO_FIELDS,
  placeOfOrigin,
  SKILL_FILE,
  type SkillDetail,
  type SkillDraft,
  type SkillDraftState,
  type SkillFile,
  type SkillPlace,
  skillPath,
} from "../../shared/skill.ts"
import { startingPointOf, startOf } from "../../shared/startingPoints.ts"
import { readSkill, writeSkill } from "../domain/frontmatter.ts"
import { tilde } from "../domain/summary.ts"
import { SkillFiles, textOfDraft } from "./SkillFiles.ts"
import { SkillIndex } from "./SkillIndex.ts"

/** The folder of the drafts, under the plugin's data folder. */
export const DRAFTS_FOLDER = "drafts"

/** The kind of the docked authors' sessions, in their origin: those about a draft follow it. */
export const DOCK_KIND = "author"

/** The editor of the draft `id`, and of a skill: where a docked author's label leads. */
export const draftRoute = (id: string) => `/p/skills/d/${id}`
export const skillRoute = (place: SkillPlace, folder: string) =>
  `/p/skills${skillPath(place, folder)}`

/** Its title (`/name`) and line for the list, from `SKILL.md` as it stands (half written, maybe). */
export const draftWordsOf = (
  files: ReadonlyArray<DraftFile>,
): { readonly title: string | null; readonly detail: string | null } => {
  const text = files.find((one) => one.path === SKILL_FILE)?.content
  if (text === undefined) return { title: null, detail: null }
  const read = readSkill(text)
  const name = read.fields.name?.trim() ?? ""
  const description = read.fields.description?.trim() ?? ""
  return {
    title: name === "" ? null : `/${name}`,
    detail: description === "" ? null : (description.split("\n")[0] ?? null),
  }
}

/** The files of a draft's folder as the editor lists them: `SKILL.md` first, folders implied. */
export const draftFilesOf = (files: ReadonlyArray<DraftFile>): ReadonlyArray<SkillFile> => {
  const folders = new Set<string>()
  for (const one of files) {
    const parts = one.path.split("/")
    for (let at = 1; at < parts.length; at++) folders.add(parts.slice(0, at).join("/"))
  }
  const listed: Array<SkillFile> = [
    ...[...folders].map(
      (path): SkillFile => ({ path, kind: "folder", size: null, linkTarget: null }),
    ),
    ...files.map(
      (one): SkillFile => ({
        path: one.path,
        kind: "file",
        size: new TextEncoder().encode(one.content).length,
        linkTarget: null,
      }),
    ),
  ]
  return listed.toSorted((a, b) =>
    a.path === SKILL_FILE ? -1 : b.path === SKILL_FILE ? 1 : a.path.localeCompare(b.path),
  )
}

/** What makes a draft: the place it is for, its starting point, and who begins it. */
export interface NewSkillDraft {
  /** Its id, chosen by who asks: asked twice, it is made once. */
  readonly id: string
  readonly place: SkillPlace
  readonly start: string | null
  /** What the editor holds as it makes it, over its starting point. */
  readonly draft: SkillDraft | null
  /** Or the name and the description "Create with Claude" asked for. */
  readonly author: { readonly name: string; readonly description: string } | null
}

/** The `SKILL.md` a new draft starts with: a starting point's, or a name and a description. */
export const firstTextOf = (
  start: string | null,
  author: { readonly name: string; readonly description: string } | null,
): {
  readonly text: string
  readonly files: ReadonlyArray<DraftFile>
  readonly executable: ReadonlyArray<string>
} => {
  const point = start === null ? undefined : startingPointOf(start)
  const name = author?.name.trim() ?? ""
  if (point !== undefined) {
    const begun = startOf(point, name === "" ? "my-skill" : name)
    return {
      text: writeSkill(null, begun.fields, begun.body),
      files: point.files.map((one) => ({ path: one.path, content: one.text })),
      executable: point.files.filter((one) => one.executable).map((one) => one.path),
    }
  }
  const description = author?.description.trim() ?? ""
  return {
    text: writeSkill(
      null,
      {
        ...NO_FIELDS,
        name: name === "" ? null : name,
        description: description === "" ? null : description,
      },
      "",
    ),
    files: [],
    executable: [],
  }
}

/**
 * The drafts of new skills: a folder `<data>/drafts/<id>/` holding `SKILL.md` and its
 * files, made by my first change or my first message to Claude, written by both, moved once into the place I choose
 * (mine: Claude Code's skills folder; a workspace's: `<workspace>/.claude/skills`) under its name.
 */
export class SkillDrafts extends Context.Service<
  SkillDrafts,
  {
    readonly drafts: Drafts
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    /** Makes the draft `id`, or gives the one already there as it is. */
    readonly create: (input: NewSkillDraft) => Effect.Effect<DraftSkill, Refused>
    readonly watch: (id: string) => Stream.Stream<SkillDraftState, Refused>
    readonly write: (
      id: string,
      draft: SkillDraft,
      base: string | null,
    ) => Effect.Effect<{ readonly digest: string }, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
    readonly promote: (
      id: string,
      place: SkillPlace,
      draft: SkillDraft,
    ) => Effect.Effect<SkillDetail, Refused>
  }
>()("@daive/plugin-skills/SkillDrafts") {
  static readonly layer = Layer.effect(
    SkillDrafts,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const path = yield* Path.Path
      const fs = yield* FileSystem.FileSystem
      const files = yield* SkillFiles
      const index = yield* SkillIndex
      const drafts = yield* makeDrafts({
        root: path.join(context.dataDirectory, DRAFTS_FOLDER),
        authorKind: DOCK_KIND,
        summaryOf: draftWordsOf,
      })

      const draftOf = (
        id: string,
        folder: string,
        all: ReadonlyArray<DraftFile>,
        changedAt: number,
        origin: string | null,
      ): DraftSkill => {
        const text = all.find((one) => one.path === SKILL_FILE)?.content ?? ""
        const read = readSkill(text)
        const { place, start } = placeOfOrigin(origin)
        return {
          id,
          place,
          start,
          path: tilde(folder, index.home),
          text,
          state: read.state,
          yamlError: read.yamlError,
          fields: read.fields,
          unknown: read.unknown,
          body: read.body,
          files: draftFilesOf(all),
          digest: draftFileDigest(text),
          changedAt,
        }
      }

      const originOf = (id: string) =>
        Effect.map(drafts.list, (all) => all.find((one) => one.id === id)?.origin ?? null)

      const create = Effect.fn("skills.SkillDrafts.create")(function* (input: NewSkillDraft) {
        if (input.place._tag === "Plugin") {
          return yield* new Refused({ message: SkillsMessages.text("refused.readOnly") })
        }
        const first = firstTextOf(input.start, input.author)
        const text = input.draft === null ? first.text : textOfDraft(null, input.draft)
        const made = yield* drafts.create({
          id: input.id,
          files: [{ path: SKILL_FILE, content: text }, ...first.files],
          origin: draftOriginOf(input.place, input.start),
        })
        // A starting point's scripts run: they keep their execute bit, through the move too.
        for (const one of first.executable) {
          yield* fs.chmod(path.join(made.folder, one), 0o755).pipe(Effect.ignore)
        }
        return draftOf(
          made.id,
          made.folder,
          made.files,
          made.changedAt,
          draftOriginOf(input.place, input.start),
        )
      })

      const watch = (id: string): Stream.Stream<SkillDraftState, Refused> =>
        Stream.unwrap(
          Effect.map(originOf(id), (origin) =>
            drafts.watch(id).pipe(
              Stream.map(
                (event): SkillDraftState =>
                  event._tag === "Gone"
                    ? { _tag: "Gone", savedAs: event.savedAs }
                    : {
                        _tag: "Draft",
                        draft: draftOf(id, event.folder, event.files, event.changedAt, origin),
                      },
              ),
            ),
          ),
        )

      const write = Effect.fn("skills.SkillDrafts.write")(function* (
        id: string,
        draft: SkillDraft,
        base: string | null,
      ) {
        const read = yield* drafts.read(id)
        const current = read.files.find((one) => one.path === SKILL_FILE)?.content ?? null
        const digest = yield* drafts.write(id, SKILL_FILE, textOfDraft(current, draft), base)
        return { digest }
      })

      const promote = Effect.fn("skills.SkillDrafts.promote")(function* (
        id: string,
        place: SkillPlace,
        draft: SkillDraft,
      ) {
        const target = yield* files.targetOfNew(place, draft)
        yield* drafts.promote(id, (snapshot) =>
          Effect.gen(function* () {
            // The form over what is there now: what Claude wrote besides stays.
            const current = snapshot.files.find((one) => one.path === SKILL_FILE)?.content ?? null
            yield* drafts.write(id, SKILL_FILE, textOfDraft(current, draft), null)
            return {
              savedAs: skillRoute(place, draft.folder),
              moveTo: target,
              cwd: target,
              label: `/${draft.folder}`,
              href: skillRoute(place, draft.folder),
              title: `/${draft.folder}`,
            }
          }),
        )
        yield* index.refresh
        return yield* files.read(place, draft.folder)
      })

      return SkillDrafts.of({
        drafts,
        changes: drafts.changes,
        create,
        watch,
        write,
        discard: Effect.fn("skills.SkillDrafts.discard")((id: string) => drafts.discard(id)),
        promote,
      })
    }),
  )
}
