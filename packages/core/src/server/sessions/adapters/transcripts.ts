import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"

/**
 * Where Claude Code keeps a session's transcript, and moving it to another folder's place
 * (`Sessions.relocate`): `<claude folder>/projects/<key of the cwd>/<session>.jsonl`, beside a
 * folder `<session>/` of what its subagents and large tool results wrote. Read from the Claude
 * Agent SDK's own code (0.3.x): the key is the cwd with every character but ASCII letters and
 * digits made `-`, cut at 200 characters and followed by a hash of the whole path when longer.
 * Nothing else Claude Code keeps is keyed by the cwd for a resume (its file history and todos go
 * by the session's id).
 */

/** How long a project key is kept whole. */
const KEY_MAX = 200

/** The 32-bit string hash Claude Code suffixes a long key with, in base 36. */
const hashOf = (text: string): string => {
  let hash = 0
  for (let at = 0; at < text.length; at++) hash = ((hash << 5) - hash + text.charCodeAt(at)) | 0
  return Math.abs(hash).toString(36)
}

/** The folder name under `projects/` of the sessions that work in `cwd`. Pure. */
export const projectKeyOf = (cwd: string): string => {
  const key = cwd.replace(/[^a-zA-Z0-9]/g, "-")
  return key.length <= KEY_MAX ? key : `${key.slice(0, KEY_MAX)}-${hashOf(cwd)}`
}

/**
 * A line of a transcript with its `cwd` told as `to` where it said `from` (or `fromReal`); any
 * other line, or one that is not JSON, as it was. Pure.
 */
export const relocatedLine = (line: string, from: ReadonlyArray<string>, to: string): string => {
  if (!line.includes('"cwd"')) return line
  try {
    const entry: unknown = JSON.parse(line)
    if (
      typeof entry === "object" &&
      entry !== null &&
      "cwd" in entry &&
      typeof entry.cwd === "string" &&
      from.includes(entry.cwd)
    ) {
      return JSON.stringify({ ...entry, cwd: to })
    }
    return line
  } catch {
    return line
  }
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  )

/** `path` with its links resolved, through its nearest folder that still exists. */
const realOf = async (path: string): Promise<string> => {
  try {
    return await realpath(path)
  } catch {
    const parent = dirname(path)
    return parent === path ? path : join(await realOf(parent), basename(path))
  }
}

/** The project folder that holds the transcript of `id`: by the keys of `from`, else by a search. */
const sourceOf = async (
  projects: string,
  id: string,
  keys: ReadonlyArray<string>,
): Promise<string | null> => {
  for (const key of keys) {
    if (await exists(join(projects, key, `${id}.jsonl`))) return join(projects, key)
  }
  const all = await readdir(projects).catch(() => [] as Array<string>)
  for (const key of all) {
    if (await exists(join(projects, key, `${id}.jsonl`))) return join(projects, key)
  }
  return null
}

/**
 * Moves the transcript of the session `id` that worked in `from` to the project folder of `to`,
 * its lines' `cwd` told as `to`, with its folder of subagents and tool results. Nothing to move
 * (a session Claude Code never kept) is no error. `to` should exist: its links are resolved as
 * Claude Code resolves them when the source folder was named after a resolved path.
 */
export const moveTranscript = async (
  claudeFolder: string,
  id: string,
  from: string,
  to: string,
): Promise<void> => {
  const projects = join(claudeFolder, "projects")
  const fromReal = await realOf(from)
  const source = await sourceOf(projects, id, [
    ...new Set([projectKeyOf(from), projectKeyOf(fromReal)]),
  ])
  if (source === null) return
  // Named as Claude Code named the source: after the resolved path when it was resolved.
  const toReal = await realOf(to)
  const resolved = basename(source) === projectKeyOf(fromReal) && fromReal !== from
  const target = join(projects, projectKeyOf(resolved ? toReal : to))
  if (target === source) return
  await mkdir(target, { recursive: true })
  const transcript = await readFile(join(source, `${id}.jsonl`), "utf8")
  const moved = transcript
    .split("\n")
    .map((line) => relocatedLine(line, [from, fromReal], resolved ? toReal : to))
    .join("\n")
  const temporary = join(target, `.${id}.${Date.now().toString(36)}.tmp`)
  await writeFile(temporary, moved, "utf8")
  await rename(temporary, join(target, `${id}.jsonl`))
  await rm(join(source, `${id}.jsonl`), { force: true })
  const extras = join(source, id)
  if (await exists(extras)) {
    await rm(join(target, id), { recursive: true, force: true })
    await rename(extras, join(target, id))
  }
}
