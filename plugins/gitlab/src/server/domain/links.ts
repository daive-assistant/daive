/**
 * The links GitLab gives are shown as "Open in GitLab": only those of the instance itself
 * are kept. A link to anywhere else (a misconfigured `external_url`, a crafted answer) is dropped,
 * or rebuilt from what Daive knows.
 */
export const linkOfInstance = (link: string | null | undefined, origin: string): string | null => {
  if (link === null || link === undefined || origin === "") return null
  try {
    const url = new URL(link)
    return url.origin === origin && url.username === "" && url.password === "" ? url.href : null
  } catch {
    return null
  }
}

/** The page of a merge request on the instance, from its reference. */
export const mergeRequestUrlOf = (
  instance: string,
  ref: { readonly project: string; readonly iid: number },
): string =>
  `${instance.replace(/\/+$/, "")}/${ref.project
    .split("/")
    .map(encodeURIComponent)
    .join("/")}/-/merge_requests/${ref.iid}`

/** `team/api` as one path segment of the API: `team%2Fapi`. */
export const projectSegment = (project: string): string => encodeURIComponent(project)
