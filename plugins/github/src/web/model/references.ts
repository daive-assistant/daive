import type { Reference } from "../../shared/reference.ts"

/**
 * The references GitHub links in a text, found in its plain text: `#12` and `acme/web#12` (a pull
 * request or an issue, opened in Daive, which asks GitHub which one it is), `@ana` (a person, on
 * GitHub). Code and links are left alone by the Markdown that calls it. Pure.
 */
export type GitHubReference =
  | { readonly _tag: "Item"; readonly ref: Reference }
  | { readonly _tag: "Person"; readonly username: string; readonly url: string }

export interface FoundReference {
  readonly start: number
  readonly end: number
  readonly text: string
  readonly reference: GitHubReference
}

// A reference starts a word: after the start, a space or an opening mark, never inside a word
// (`a@b.c` is an address, `x#1` is not an issue).
const PATTERN =
  /(?<=^|[\s([{"'«])(?:(?<repository>[A-Za-z0-9][A-Za-z0-9_-]*\/[A-Za-z0-9_.-]+)?#(?<number>[1-9]\d{0,8})|@(?<user>[A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?))(?![\w/])/g

/**
 * The references in `text`, written in `repository`; `origin` is the server's, where a person's
 * page is.
 */
export const referencesIn = (
  text: string,
  repository: string,
  origin: string,
): ReadonlyArray<FoundReference> =>
  [...text.matchAll(PATTERN)].map((match) => {
    const { user, number, repository: named } = match.groups ?? {}
    return {
      start: match.index,
      end: match.index + match[0].length,
      text: match[0],
      reference:
        user !== undefined
          ? { _tag: "Person", username: user, url: `${origin}/${user}` }
          : {
              _tag: "Item",
              ref: { repository: named ?? repository, number: Number(number) },
            },
    }
  })
