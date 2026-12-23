import { createHash } from "node:crypto"
import {
  type DraftFile,
  type Issue,
  issueOf,
  type NamedSchema,
  Refused,
} from "@daive/sdk/contracts"
import { writeAtomically } from "@daive/sdk/server"
import { Effect, FileSystem, Path } from "effect"
import { TemplatesMessages } from "../../messages.ts"
import { readTemplateFile } from "../../shared/issues.ts"
import { markdownIssues } from "../../shared/markdown.ts"
import {
  FIXTURES_FOLDER,
  isTemplatePath,
  MARKDOWN_FILE,
  markdownOf,
  SOURCES_FOLDER,
  TEMPLATE_FILE,
  TEMPLATE_LIMITS,
  type TemplateFile,
  VIEW_FILE,
} from "../../shared/template.ts"

export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex")

/** The digest of files: their paths and texts, whatever their order. */
export const digestOfFiles = (files: ReadonlyArray<DraftFile>): string =>
  sha256(
    JSON.stringify(
      files
        .map((one) => [one.path, one.content] as const)
        .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ),
  )

/** The code of a template among its files: what is compiled, and nothing else. */
export const sourcesOf = (files: ReadonlyArray<DraftFile>): ReadonlyArray<DraftFile> =>
  files.filter((one) => one.path.startsWith(`${SOURCES_FOLDER}/`))

/** A template's folder, read. */
export interface TemplateFolder {
  readonly files: ReadonlyArray<DraftFile>
  /** The digest of its code. */
  readonly digest: string
  readonly file: TemplateFile | null
  /** The text of a Markdown template; `null` for a view. */
  readonly text: string | null
  readonly issues: ReadonlyArray<Issue>
}

/**
 * The folder `dir` read as a template: its `template.json`, its code and its samples, no other
 * file. A link is never followed, whatever it leads to: it is an issue, and its file is not there
 * for the compiler. Nor is a file too long, or past the most a template holds. Its inputs and
 * outputs follow `schemas`.
 */
export const readTemplateFolder = Effect.fnUntraced(function* (
  dir: string,
  schemas: ReadonlyArray<NamedSchema>,
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const files: Array<DraftFile> = []
  const issues: Array<Issue> = []
  const visit = (relative: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const names = yield* fs
        .readDirectory(path.join(dir, relative))
        .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
      for (const name of names.toSorted()) {
        const at = relative === "" ? name : `${relative}/${name}`
        const top = relative === ""
        if (name.startsWith(".")) continue
        if (top && ![TEMPLATE_FILE, SOURCES_FOLDER, FIXTURES_FOLDER].includes(name)) continue
        const info = yield* fs.lstat(path.join(dir, at)).pipe(Effect.orElseSucceed(() => null))
        if (info?.type === "SymbolicLink") {
          issues.push(issueOf(TemplatesMessages.text("issue.link", { path: at }), at))
        } else if (info?.type === "Directory") {
          if (at.split("/").length <= 8) yield* visit(at)
        } else if (info?.type === "File" && isTemplatePath(at)) {
          if (files.length >= TEMPLATE_LIMITS.files) {
            issues.push(
              issueOf(TemplatesMessages.text("issue.tooMany", { max: TEMPLATE_LIMITS.files }), at),
            )
            return
          }
          if (Number(info.size) > TEMPLATE_LIMITS.fileBytes) {
            issues.push(issueOf(TemplatesMessages.text("issue.tooLong", { path: at }), at))
            continue
          }
          const content = yield* fs
            .readFileString(path.join(dir, at))
            .pipe(Effect.orElseSucceed(() => null))
          if (content !== null) files.push({ path: at, content })
        }
      }
    })
  yield* visit("")
  const has = (at: string) => files.some((one) => one.path === at)
  const read = readTemplateFile(
    files.find((one) => one.path === TEMPLATE_FILE)?.content ?? null,
    schemas,
  )
  const text = markdownOf(read.file, files)
  // The text of the one and the code of the other are not files of theirs.
  const own = files.filter(
    (one) =>
      !one.path.startsWith(`${SOURCES_FOLDER}/`) ||
      (one.path === MARKDOWN_FILE) === (text !== null),
  )
  if (text === null && !has(VIEW_FILE)) {
    issues.push(issueOf(TemplatesMessages.text("issue.noView"), VIEW_FILE))
  }
  if (text !== null) {
    if (!has(MARKDOWN_FILE)) {
      issues.push(issueOf(TemplatesMessages.text("issue.noText"), MARKDOWN_FILE))
    } else if (read.file !== null) issues.push(...markdownIssues(text, read.file, null))
  }
  const folder: TemplateFolder = {
    files: own,
    digest: digestOfFiles(sourcesOf(own)),
    file: read.file,
    text,
    issues: [...read.issues, ...issues],
  }
  return folder
})

const refused = (message: Parameters<typeof issueOf>[0]) => new Refused({ message })

/**
 * Writes the file `at` of the template in `dir`, or deletes it (`null`), as the editor read it
 * (`base`, `null` to write over it): one of the files Daive reads of a template, and never through
 * a link.
 */
export const writeTemplateFile = Effect.fnUntraced(function* (
  dir: string,
  at: string,
  content: string | null,
  base: string | null,
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  if (!isTemplatePath(at)) {
    return yield* refused(TemplatesMessages.text("refused.path", { path: at }))
  }
  if (content !== null && Buffer.byteLength(content) > TEMPLATE_LIMITS.fileBytes) {
    return yield* refused(TemplatesMessages.text("issue.tooLong", { path: at }))
  }
  const parts = at.split("/")
  for (let end = 1; end <= parts.length; end += 1) {
    const info = yield* fs
      .lstat(path.join(dir, ...parts.slice(0, end)))
      .pipe(Effect.orElseSucceed(() => null))
    if (info?.type === "SymbolicLink") {
      return yield* refused(
        TemplatesMessages.text("issue.link", { path: parts.slice(0, end).join("/") }),
      )
    }
  }
  const file = path.join(dir, at)
  const held = yield* fs.readFileString(file).pipe(Effect.orElseSucceed(() => null))
  if (base !== null && (held ?? "") !== base) {
    return yield* refused(TemplatesMessages.text("refused.changed", { path: at }))
  }
  const written =
    content === null
      ? fs.remove(file, { force: true })
      : Effect.andThen(
          fs.makeDirectory(path.dirname(file), { recursive: true }),
          writeAtomically(file, content),
        )
  yield* written.pipe(
    Effect.mapError((error) =>
      refused(TemplatesMessages.text("refused.writeFailed", { reason: error.message })),
    ),
  )
})
