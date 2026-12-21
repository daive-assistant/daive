/**
 * What `git merge-tree --write-tree -z --messages` writes. Pure.
 *
 * `<tree>\0`, then one `<mode> <object> <stage>\t<path>\0` per conflicted entry, an empty field,
 * then the messages: `<n>\0<path 1>\0…<path n>\0<type>\0<message>\0` each.
 */

export interface MergeEntry {
  readonly mode: string
  readonly object: string
  readonly stage: number
  readonly path: string
}

export interface MergeMessage {
  readonly paths: ReadonlyArray<string>
  readonly type: string
  readonly message: string
}

export interface MergeOutput {
  readonly tree: string
  readonly entries: ReadonlyArray<MergeEntry>
  readonly messages: ReadonlyArray<MergeMessage>
}

const ENTRY = /^(\d{6}) ([0-9a-f]{40,64}) ([0-3])\t([\s\S]+)$/

/** The output read, or `null` when it is not one (no tree first). */
export const parseMergeTree = (output: string): MergeOutput | null => {
  const fields = output.split("\0")
  const tree = fields[0] ?? ""
  if (!/^[0-9a-f]{40,64}$/.test(tree)) return null
  const entries: Array<MergeEntry> = []
  let at = 1
  for (; at < fields.length; at++) {
    const field = fields[at] ?? ""
    if (field === "") {
      at++
      break
    }
    const match = ENTRY.exec(field)
    if (match === null) return null
    entries.push({
      mode: match[1] ?? "",
      object: match[2] ?? "",
      stage: Number(match[3]),
      path: match[4] ?? "",
    })
  }
  const messages: Array<MergeMessage> = []
  while (at < fields.length) {
    const count = Number(fields[at])
    if (fields[at] === "" || !Number.isInteger(count) || count < 0) break
    const paths = fields.slice(at + 1, at + 1 + count)
    const type = fields[at + 1 + count]
    const message = fields[at + 2 + count]
    if (type === undefined || message === undefined) break
    messages.push({ paths, type, message: message.trimEnd() })
    at += count + 3
  }
  return { tree, entries, messages }
}

/** A conflicted path: its stages, and the types of the messages that name it. */
export interface ConflictedPath {
  readonly path: string
  readonly stages: ReadonlySet<number>
  readonly types: ReadonlyArray<string>
}

/** The conflicted paths of an output, in git's order, those `ignored` left out. */
export const conflictedPaths = (
  output: MergeOutput,
  ignored: (path: string) => boolean,
): ReadonlyArray<ConflictedPath> => {
  const byPath = new Map<string, { stages: Set<number>; types: Array<string> }>()
  for (const entry of output.entries) {
    if (ignored(entry.path)) continue
    const known = byPath.get(entry.path) ?? { stages: new Set<number>(), types: [] }
    known.stages.add(entry.stage)
    byPath.set(entry.path, known)
  }
  for (const message of output.messages) {
    for (const path of message.paths) byPath.get(path)?.types.push(message.type)
  }
  return [...byPath].map(([path, { stages, types }]) => ({ path, stages, types }))
}

/**
 * How a path clashes. Not from git's words but from what is there: our markers in the merged file
 * and a stage 1, `content`; our markers and no stage 1, `addAdd`; a `CONFLICT (modify/delete)`,
 * `modifyDelete`; anything else, `other` (a word git changes one day falls there, without error).
 */
export const kindOf = (
  path: ConflictedPath,
  ourMarkers: boolean,
): "content" | "addAdd" | "modifyDelete" | "other" => {
  if (ourMarkers) return path.stages.has(1) ? "content" : "addAdd"
  if (path.types.includes("CONFLICT (modify/delete)")) return "modifyDelete"
  return "other"
}
