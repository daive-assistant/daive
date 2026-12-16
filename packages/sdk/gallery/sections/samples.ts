import type { PathEntry } from "../../src/ui/index.ts"

/** A patch as `git diff` writes it: two hunks, a blank context line, a long unchanged run. */
export const SAMPLE_PATCH = `diff --git a/src/auth/redirect.ts b/src/auth/redirect.ts
index 3b18e51..a9d4c02 100644
--- a/src/auth/redirect.ts
+++ b/src/auth/redirect.ts
@@ -12,22 +12,25 @@ import { routes } from "../routes.ts"
 
 export const redirectAfterLogin = (session: Session, target: string | null) => {
-  if (target === null) return routes.home
-  return target
+  if (target === null || !isSafe(target)) return routes.home
+  const url = new URL(target, location.origin)
+  url.searchParams.delete("token")
+  return url.pathname + url.search
 }
 
 const isSafe = (target: string) => {
   if (target.startsWith("//")) return false
   if (!target.startsWith("/")) return false
   const url = new URL(target, location.origin)
   return url.origin === location.origin
 }
 
 export const logout = (session: Session) => {
   session.clear()
   storage.remove("last-route")
   analytics.reset()
   location.assign(routes.login)
 }
 
-export const SESSION_TTL = 3600
+export const SESSION_TTL = 8 * 3600
+// Eight hours: a working day, as the security team asked.
@@ -80,3 +83,3 @@ export const refresh = async (session: Session) => {
   const answer = await fetch(routes.refresh, { method: "POST" })
-  if (!answer.ok) throw new Error("refresh failed")
+  if (!answer.ok) throw new RefreshFailed(answer.status)
   return answer.json()
`

/** A small folder tree for `PathField`: `~` is the home folder. */
const TREE: Readonly<Record<string, ReadonlyArray<Omit<PathEntry, "path">>>> = {
  "~": [
    { name: "code", kind: "dir" },
    { name: "Documents", kind: "dir" },
    { name: "Downloads", kind: "dir" },
    { name: "notes.md", kind: "file" },
  ],
  "~/code": [
    { name: "api", kind: "git" },
    { name: "web", kind: "git" },
    { name: "design-system", kind: "git" },
    { name: "scratch", kind: "dir" },
    { name: "web-legacy", kind: "git" },
  ],
  "~/code/api": [
    { name: "src", kind: "dir" },
    { name: "test", kind: "dir" },
    { name: "package.json", kind: "file" },
  ],
}

export const browseSample =
  (notes: { readonly git: string; readonly added: string }) =>
  (dir: string): Promise<ReadonlyArray<PathEntry>> =>
    new Promise((resolve, reject) => {
      const entries = TREE[dir]
      setTimeout(() => {
        if (entries === undefined) {
          if (dir.startsWith("~")) resolve([])
          else reject(new Error("unreadable"))
          return
        }
        resolve(
          entries.map((entry) => ({
            ...entry,
            path: `${dir}/${entry.name}`,
            note: entry.kind === "git" ? notes.git : undefined,
            disabledReason: entry.name === "web" ? notes.added : undefined,
          })),
        )
      }, 120)
    })

export const BRANCHES = [
  "main",
  "develop",
  "feat/login-redirect",
  "feat/pipeline-pagination",
  "fix/main-crash-on-logout",
  "release/2026.12",
  "docs/contributing",
] as const

export const PROJECTS = [
  "team/api",
  "team/web",
  "team/design-system",
  "platform/infra",
  "platform/observability",
  "mobile/ios",
  "mobile/android",
] as const

/** Merge requests opened and merged per week, twelve weeks from Monday 7 September 2026. */
export const MRS_PER_WEEK = {
  start: Date.UTC(2026, 8, 7, 12),
  opened: [12, 9, 14, 11, 17, 8, 13, 19, 15, 21, 18, 24],
  merged: [8, 10, 9, 12, 13, null, 11, 14, 16, 15, 19, 20],
} as const

/** Errors per hour on each side, from 8 a.m. on a Monday. */
export const ERRORS_PER_HOUR = {
  start: Date.UTC(2026, 11, 7, 8),
  server: [3, 5, 4, 12, 28, 9, 6, 4, 7, 15, 6, 2],
  browser: [1, 2, 6, 4, 9, 11, 3, 2, 5, 8, 4, 1],
} as const

/** Pipelines per day of a week, by how they ended. */
export const PIPELINES_PER_DAY = {
  start: Date.UTC(2026, 11, 7, 12),
  passed: [42, 51, 38, 47, 55, 6, 3],
  failed: [6, 9, 4, 12, 7, 1, 0],
  canceled: [2, 1, 3, 2, 4, 0, 1],
} as const

/** Open issues by label, as Forge names them (written by someone else: not translated). */
export const ISSUES_BY_LABEL: ReadonlyArray<readonly [string, number]> = [
  ["bug", 34],
  ["frontend", 27],
  ["backend", 22],
  ["tech-debt", 15],
  ["needs-design-review-before-implementation", 9],
  ["security", 6],
  ["docs", 4],
]

/** Merge requests merged last month by project: eight projects, more than the six colours. */
export const MRS_BY_PROJECT: ReadonlyArray<readonly [string, number]> = [
  ["team/api", 48],
  ["team/web", 39],
  ["team/design-system", 17],
  ["platform/infra", 12],
  ["platform/observability", 7],
  ["mobile/ios", 5],
  ["mobile/android", 4],
  ["docs/handbook", 2],
]

/** Median pipeline duration in minutes, per project and per week: six series, every look. */
export const PIPELINE_MINUTES: ReadonlyArray<readonly [string, ReadonlyArray<number>]> = [
  ["team/api", [14, 15, 13, 16, 18, 17, 15, 14]],
  ["team/web", [9, 10, 11, 10, 9, 12, 13, 12]],
  ["team/design-system", [6, 6, 7, 5, 6, 6, 7, 8]],
  ["platform/infra", [22, 21, 24, 26, 23, 25, 27, 26]],
  ["mobile/ios", [31, 29, 33, 30, 34, 32, 35, 33]],
  ["mobile/android", [27, 28, 26, 29, 27, 30, 28, 31]],
]
