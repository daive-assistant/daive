import type { Reference } from "../../shared/reference.ts"

/**
 * The links GitHub gives are shown as "Open on GitHub": only those of the server itself are kept. A
 * link to anywhere else (a crafted answer) is dropped, or rebuilt from what Daive knows.
 */
export const linkOfServer = (link: string | null | undefined, origin: string): string | null => {
  if (link === null || link === undefined || origin === "") return null
  try {
    const url = new URL(link)
    return url.origin === origin && url.username === "" && url.password === "" ? url.href : null
  } catch {
    return null
  }
}

/** A link a check gives to its own page, anywhere on the web: http(s) alone, no credentials. */
export const linkOfCheck = (link: string | null | undefined): string | null => {
  if (link === null || link === undefined) return null
  try {
    const url = new URL(link)
    return (url.protocol === "https:" || url.protocol === "http:") &&
      url.username === "" &&
      url.password === ""
      ? url.href
      : null
  } catch {
    return null
  }
}

/** The page of an issue or a pull request on the server, from its reference. */
export const pageUrlOf = (origin: string, kind: "pull" | "issues", ref: Reference): string =>
  `${origin}/${ref.repository}/${kind}/${ref.number}`

/** `acme/api` as the path of its REST routes: `/repos/acme/api`. */
export const repositoryPath = (repository: string): string =>
  `/repos/${repository.split("/").map(encodeURIComponent).join("/")}`
