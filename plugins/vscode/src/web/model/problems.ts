import type { Problems } from "../../shared/index.ts"

/** One problem as my message names it: `@<file>#<line> <message>`. Pure. */
export const problemMentionOf = (problem: Problems[number]): string =>
  `@${problem.file}#${problem.line} ${problem.message}`

/**
 * What `Ask Claude to fix them` writes in my message: `ask` (« Fix these problems on lines you
 * wrote: »), then the problem on the same line, or each on a line of its own when there are
 * several. Never sent: I send it. Pure.
 */
export const fixTextOf = (ask: string, problems: Problems): string => {
  const named = problems.map(problemMentionOf)
  return [ask, ...named].join(named.length === 1 ? " " : "\n")
}

/** How many problems the strip names under its sentence. */
export const PROBLEMS_SHOWN = 3

/** Where the strip names a problem: `<file>:<line>`. Pure. */
export const problemPlaceOf = (problem: Problems[number]): string =>
  `${problem.file}:${problem.line}`
