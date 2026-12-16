import type { RepoSpec } from "@daive/sdk/sandbox"

/**
 * The core's repositories of every sandbox: `api`, which `ready` adds as a workspace, and `web`,
 * which stays a plain folder. Small, made-up projects; nothing of a real one.
 */
export const CORE_REPOS: ReadonlyArray<RepoSpec> = [
  {
    name: "api",
    files: {
      "README.md": "# api\n\nThe API of the sandbox's made-up product.\n",
      "package.json": `${JSON.stringify(
        {
          name: "api",
          private: true,
          type: "module",
          scripts: { test: "node --test" },
        },
        null,
        2,
      )}\n`,
      "src/index.js": 'export const health = () => ({ status: "ok" })\n',
      "src/index.test.js":
        'import assert from "node:assert"\nimport { test } from "node:test"\nimport { health } from "./index.js"\n\ntest("health", () => assert.deepStrictEqual(health(), { status: "ok" }))\n',
    },
    // Branches on the remote, as work under way would be.
    branches: [
      {
        name: "fix-login-redirect",
        pushed: true,
        files: {
          "src/login.js":
            'export const afterLogin = (next) => (next?.startsWith("/") ? next : "/")\n',
        },
      },
      {
        name: "audit-export",
        pushed: true,
        files: {
          "src/audit.js":
            'export const toCsv = (rows) => rows.map((row) => row.join(",")).join("\\n")\n',
        },
      },
    ],
  },
  {
    name: "web",
    files: {
      "README.md": "# web\n\nThe web front of the sandbox's made-up product.\n",
      "index.html":
        '<!doctype html>\n<html lang="en">\n  <head><title>web</title></head>\n  <body><main id="app"></main></body>\n</html>\n',
    },
  },
]

/** The workspace `ready` adds: the repository `api`. */
export const READY_WORKSPACE = "api"

/**
 * The sessions `ready` holds in its workspace, never started: one in its folder, one in a
 * worktree of its own.
 */
export const READY_SESSIONS: ReadonlyArray<{
  readonly title: string
  readonly isolated: boolean
}> = [
  { title: "Look around the API", isolated: false },
  { title: "Add a version endpoint", isolated: true },
]
