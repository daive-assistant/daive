import { foldersJudged, type Judged, topsJudged } from "./idle.ts"
import { escapeRegExp, foldersIn, readRepoFile, type Source, stringLiteralsOf } from "./scan.ts"

/** An exception: the file may hold the literal. */
export interface AllowedName {
  readonly path: string
  readonly literal: string
  readonly reason: string
}

/** Whether a literal names the plugin: its id, a name under it, its route, its package. */
export const namesPlugin = (value: string, id: string): boolean => {
  const name = escapeRegExp(id)
  return (
    new RegExp(`^${name}$`).test(value) ||
    new RegExp(`^${name}[._]`).test(value) ||
    new RegExp(`/p/${name}(?![a-z0-9-])`).test(value) ||
    new RegExp(`(?<![a-z0-9-])plugin-${name}(?![a-z0-9-])`).test(value)
  )
}

export interface NameViolation {
  readonly path: string
  readonly line: number
  readonly literal: string
  readonly plugin: string
}

/** The literals of the sources that name one of the plugins, minus the allowed ones. */
export const nameViolations = (
  sources: ReadonlyArray<Source>,
  ids: ReadonlyArray<string>,
  allowed: ReadonlyArray<AllowedName>,
): ReadonlyArray<NameViolation> =>
  sources.flatMap((source) =>
    stringLiteralsOf(source.text).flatMap((literal) => {
      const plugin = ids.find((id) => namesPlugin(literal.value, id))
      const excused = allowed.some(
        (entry) => entry.path === source.path && entry.literal === literal.value,
      )
      return plugin === undefined || excused
        ? []
        : [{ path: source.path, line: literal.line, literal: literal.value, plugin }]
    }),
  )

const ALLOWED_FILE = "test/architecture/allowed-names.json"

/**
 * The folders the core keeps its code in (not its tests): the `src` of every package. The core's
 * test harness is in its sources (`packages/core/src/testing`), and so is the sandbox's
 * (`packages/sandbox/src/testing`). A project (`examples/<name>`) is not the core: its config is
 * where plugins are named.
 */
export const coreFolders = (): ReadonlyArray<string> =>
  foldersIn("packages").map((name) => `packages/${name}/src`)

/**
 * The folders of that list that are not there, and why. Any other folder of the list that holds
 * no source fails (`idle.ts`), as does one named here once it holds one.
 */
export const NOT_THERE: Readonly<Record<string, string>> = {}

/**
 * The tops of the workspace that are not the core, and why (`topsJudged`): a top the workspace
 * gains is the core's or not by what is written here, never by saying nothing.
 */
export const NOT_THE_CORE: Readonly<Record<string, string>> = {
  plugins: "a plugin names itself, and the plugins it declares (imports.rules.ts)",
  examples: "a project is where plugins are named: its config lists them, its plugins are its own",
  website:
    "the project's site: pages for people, which tell of a plugin as an example, and ship in no package",
}

/** What the list of the core's folders reads of each top of the workspace (`idle.ts`). */
export const coreTopsJudged = (
  tops: ReadonlyArray<string>,
  folders: ReadonlyArray<string> = coreFolders(),
  left: Readonly<Record<string, string>> = NOT_THE_CORE,
): ReadonlyArray<Judged> => topsJudged("the core knows no feature", tops, folders, left)

/** What the rule judged (`idle.ts`): plugins to look for, and the sources of each folder it reads. */
export const coreNamesJudged = (
  sources: ReadonlyArray<Source>,
  ids: ReadonlyArray<string>,
  folders: ReadonlyArray<string> = coreFolders(),
  absent: Readonly<Record<string, string>> = NOT_THERE,
): ReadonlyArray<Judged> => [
  {
    rule: "the core knows no feature, the plugins it looks for ({plugins/*,examples/*/plugins/*}/daive-plugin.json)",
    count: ids.length,
  },
  ...foldersJudged("the core knows no feature", folders, sources, absent),
]

export const allowedNames = (): ReadonlyArray<AllowedName> =>
  JSON.parse(readRepoFile(ALLOWED_FILE)) as ReadonlyArray<AllowedName>
