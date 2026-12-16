/**
 * The references GitLab links in a description, found in its plain text: `!38` and `team/web!12`
 * (a merge request, opened in Daive), `#12` and `team/web#12` (an issue, on GitLab), `@ana` (a
 * person, on GitLab). Code and links are left alone by the Markdown that calls it. Pure.
 */
export type GitLabReference =
  | { readonly _tag: "MergeRequest"; readonly project: string; readonly iid: number }
  | { readonly _tag: "Issue"; readonly project: string; readonly iid: number; readonly url: string }
  | { readonly _tag: "Person"; readonly username: string; readonly url: string }

export interface FoundReference {
  readonly start: number
  readonly end: number
  readonly text: string
  readonly reference: GitLabReference
}

// A reference starts a word: after the start, a space or an opening mark, never inside a word
// (`a@b.c` is an address, `x#1` is not an issue).
const PATTERN =
  /(?<=^|[\s([{"'«])(?:(?<project>[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)?(?<sigil>[!#])(?<iid>\d+)|@(?<user>[A-Za-z0-9_][A-Za-z0-9_.-]*[A-Za-z0-9_]|[A-Za-z0-9_]))(?![\w/])/g

/**
 * The references in `text`. `project` is the merge request's own (`team/api`), `url` its address
 * on GitLab: an issue and a person link to the same GitLab.
 */
export const referencesIn = (
  text: string,
  project: string,
  url: string,
): ReadonlyArray<FoundReference> => {
  const base = url.includes("/-/") ? url.slice(0, url.indexOf("/-/")) : url
  const origin = base.slice(0, base.length - project.length).replace(/\/$/, "")
  const found: Array<FoundReference> = []
  for (const match of text.matchAll(PATTERN)) {
    const groups = match.groups ?? {}
    const start = match.index ?? 0
    const end = start + match[0].length
    if (groups.user !== undefined) {
      found.push({
        start,
        end,
        text: match[0],
        reference: { _tag: "Person", username: groups.user, url: `${origin}/${groups.user}` },
      })
      continue
    }
    const inProject = groups.project ?? project
    const iid = Number(groups.iid)
    found.push({
      start,
      end,
      text: match[0],
      reference:
        groups.sigil === "!"
          ? { _tag: "MergeRequest", project: inProject, iid }
          : {
              _tag: "Issue",
              project: inProject,
              iid,
              url: `${origin}/${inProject}/-/issues/${iid}`,
            },
    })
  }
  return found
}
