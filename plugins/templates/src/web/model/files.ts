/** What I typed in a file and is not on the disk yet, over the text I typed it on (`base`). */
export interface Edit {
  readonly content: string
  readonly base: string
}

/** The files of a folder as an editor holds them: on the disk, and what I typed over them. */
export interface Files {
  readonly disk: Readonly<Record<string, string>>
  readonly edits: Readonly<Record<string, Edit>>
}

export type FilesEvent =
  /** The folder as it is read now. */
  | {
      readonly _tag: "Disk"
      readonly files: ReadonlyArray<{ readonly path: string; readonly content: string }>
    }
  | { readonly _tag: "Typed"; readonly path: string; readonly content: string }
  /** `content` is written; `null`: the file is deleted. */
  | { readonly _tag: "Wrote"; readonly path: string; readonly content: string | null }
  | { readonly _tag: "TakeTheirs"; readonly path: string }
  | { readonly _tag: "KeepMine"; readonly path: string }

export const NO_FILES: Files = { disk: {}, edits: {} }

const without = <A>(record: Readonly<Record<string, A>>, key: string) => {
  const { [key]: _, ...rest } = record
  return rest
}

/** Pure: an edit the disk caught up with goes; one the disk moved under stays, in conflict. */
export const reduceFiles = (files: Files, event: FilesEvent): Files => {
  switch (event._tag) {
    case "Disk": {
      const disk = Object.fromEntries(event.files.map((one) => [one.path, one.content]))
      const edits = Object.fromEntries(
        Object.entries(files.edits).filter(([path, edit]) => disk[path] !== edit.content),
      )
      return { disk, edits }
    }
    case "Typed": {
      const { path, content } = event
      const held = files.edits[path]
      const base = held?.base ?? files.disk[path] ?? ""
      return content === files.disk[path]
        ? { ...files, edits: without(files.edits, path) }
        : { ...files, edits: { ...files.edits, [path]: { content, base } } }
    }
    case "Wrote": {
      const { path, content } = event
      if (content === null) {
        return { disk: without(files.disk, path), edits: without(files.edits, path) }
      }
      const disk = { ...files.disk, [path]: content }
      const held = files.edits[path]
      return held === undefined || held.content === content
        ? { disk, edits: without(files.edits, path) }
        : { disk, edits: { ...files.edits, [path]: { ...held, base: content } } }
    }
    case "TakeTheirs":
      return { ...files, edits: without(files.edits, event.path) }
    case "KeepMine": {
      const held = files.edits[event.path]
      if (held === undefined) return files
      const base = files.disk[event.path] ?? ""
      return { ...files, edits: { ...files.edits, [event.path]: { ...held, base } } }
    }
  }
}

/** The text of `path` as the editor shows it; `undefined` without such a file. */
export const textOf = (files: Files, path: string): string | undefined =>
  files.edits[path]?.content ?? files.disk[path]

/** The files whose disk moved while I typed: mine wait until I choose. */
export const conflictsOf = (files: Files): ReadonlyArray<string> =>
  Object.entries(files.edits).flatMap(([path, edit]) =>
    (files.disk[path] ?? "") === edit.base ? [] : [path],
  )

/** What there is to write: what I typed, but for the conflicts. */
export const pendingOf = (
  files: Files,
): ReadonlyArray<{ readonly path: string; readonly content: string; readonly base: string }> => {
  const conflicts = conflictsOf(files)
  return Object.entries(files.edits).flatMap(([path, edit]) =>
    conflicts.includes(path) ? [] : [{ path, ...edit }],
  )
}

const RANKS = [/^src\/index\.tsx$/, /^src\//, /^fixtures\//]

const rankOf = (path: string): number => {
  const rank = RANKS.findIndex((pattern) => pattern.test(path))
  return rank === -1 ? RANKS.length : rank
}

/** The files in the order of their tabs: the view, the rest of the code, the samples, the rest. */
export const pathsOf = (files: Files): ReadonlyArray<string> =>
  [...new Set([...Object.keys(files.disk), ...Object.keys(files.edits)])].toSorted(
    (a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b),
  )
