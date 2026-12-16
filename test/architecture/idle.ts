/**
 * No rule of this suite may go idle. A rule names what it judges by its path: once that folder
 * moves, the rule has nothing left to judge and stays green, and nobody sees that it stopped
 * guarding anything. So every table says, rule by rule, what it judged of the repository
 * (`<table>Judged`), and its test fails on a rule that judged nothing, by the rule's name.
 *
 * A table that reads every package draws its folders from the tops it knows (`packages`, `plugins`…):
 * a top the workspace gains would be read by no rule, and no rule would be idle for it. So such a
 * table also answers for every top of the workspace (`topsJudged`): it reads it, or says why not.
 *
 * A rule about something that is not there on purpose says so in its table (`absent`, with why):
 * the check exempts nothing by itself. A rule said absent that does judge fails too, since a mark
 * left behind would hide the day its folder goes.
 */

import type { Source } from "./scan.ts"

/** What a rule judged of the repository. */
export interface Judged {
  /** The rule as its table names it, with the path it is about. */
  readonly rule: string
  /** How many files or folders of the repository it was applied to. */
  readonly count: number
  /** Why it judges nothing, when its table says it does not. */
  readonly absent?: string
}

/** The rules that judged nothing, and those said absent that judged something, a sentence each. */
export const idleRules = (judged: ReadonlyArray<Judged>): ReadonlyArray<string> =>
  judged.flatMap(({ rule, count, absent }) => {
    if (absent === undefined) {
      return count > 0
        ? []
        : [`${rule}: judged nothing. If what it names moved, name it where it is now`]
    }
    return count === 0
      ? []
      : [`${rule}: said absent (${absent}) but judged ${count}. Remove the mark`]
  })

/**
 * One row per folder a rule reads: the sources it holds. `absent` names the folders of the list
 * that are not there, and why; a folder it names that the rule does not read is a row that fails.
 */
export const foldersJudged = (
  rule: string,
  folders: ReadonlyArray<string>,
  sources: ReadonlyArray<Source>,
  absent: Readonly<Record<string, string>> = {},
): ReadonlyArray<Judged> => [
  ...folders.map((folder) => {
    const why = absent[folder]
    return {
      rule: `${rule}: ${folder}`,
      count: sources.filter((source) => source.path.startsWith(`${folder}/`)).length,
      ...(why === undefined ? {} : { absent: why }),
    }
  }),
  ...Object.keys(absent)
    .filter((folder) => !folders.includes(folder))
    .map((folder) => ({
      rule: `${rule}: ${folder}, said absent, which it does not read`,
      count: 0,
    })),
]

/**
 * One row per top of the workspace (`workspaceTops`): the folders a table reads under it. A table
 * lists its folders from tops it names itself, so a top the workspace gains is read by no rule and
 * nothing else fails: this row does, until the table reads the new top or says in `left` why it
 * does not. A top said left that the table reads fails too, as does one that is no top at all.
 */
export const topsJudged = (
  rule: string,
  tops: ReadonlyArray<string>,
  folders: ReadonlyArray<string>,
  left: Readonly<Record<string, string>> = {},
): ReadonlyArray<Judged> => [
  ...tops.map((top) => {
    const why = left[top]
    return {
      rule: `${rule}: the workspace's ${top}/`,
      count: folders.filter((folder) => folder.startsWith(`${top}/`)).length,
      ...(why === undefined ? {} : { absent: why }),
    }
  }),
  ...Object.keys(left)
    .filter((top) => !tops.includes(top))
    .map((top) => ({
      rule: `${rule}: ${top}/, said left out, which is no top of the workspace`,
      count: 0,
    })),
]

/** One row per file a rule names: whether it is among the sources. */
export const filesJudged = (
  rule: string,
  files: ReadonlyArray<string>,
  sources: ReadonlyArray<Source>,
): ReadonlyArray<Judged> =>
  files.map((file) => ({
    rule: `${rule}: ${file}`,
    count: sources.some((source) => source.path === file) ? 1 : 0,
  }))
