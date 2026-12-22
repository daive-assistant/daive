import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { textKeyOf } from "@daive/sandbox/testing"
import { Effect, Option, Stream as S, type Stream } from "effect"

/** The first value of `stream` that `ok` accepts, within 10 seconds. */
export const first = <A, E, R>(stream: Stream.Stream<A, E, R>, ok: (value: A) => boolean) =>
  stream.pipe(S.filter(ok), S.runHead, Effect.timeout("10 seconds"), Effect.map(Option.getOrThrow))

/** The plugins a project with Skills lists: Agents, which it needs, then itself. */
export const PLUGINS = [
  fileURLToPath(new URL("../../agents", import.meta.url)),
  fileURLToPath(new URL("..", import.meta.url)),
]

/** The key of what `effect` was refused with, `null` when it failed otherwise. */
export const refusal = <A, E extends { readonly _tag: string }, R>(
  effect: Effect.Effect<A, E, R>,
) => Effect.map(Effect.flip(effect), textKeyOf)

/** A `SKILL.md` with `frontmatter` (YAML lines) and `body`. */
export const skillText = (frontmatter: string, body = "Do it.\n") =>
  `---\n${frontmatter}\n---\n${body}`

/** Writes `files` (relative path → text) under `root`. */
export const writeTree = (root: string, files: Readonly<Record<string, string>>) => {
  for (const [file, text] of Object.entries(files)) {
    const at = join(root, file)
    mkdirSync(dirname(at), { recursive: true })
    writeFileSync(at, text)
  }
}

/**
 * A home for a test, made before its app starts: its Claude folder is `<home>/user-home/.claude`,
 * as the app under test gives Claude Code. Real paths (`/private/var` on macOS).
 */
export const testHome = () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "daive-skills-test-")))
  const userHome = join(home, "user-home")
  const claude = join(userHome, ".claude")
  const outside = join(home, "outside")
  mkdirSync(join(claude, "skills"), { recursive: true })
  mkdirSync(outside, { recursive: true })
  return { home, userHome, claude, skills: join(claude, "skills"), outside }
}

export const link = (target: string, at: string) => {
  mkdirSync(dirname(at), { recursive: true })
  symlinkSync(target, at)
}
