import { configDefaults, defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    // A project's state (`.daive/`) is a person's data, what is built is no source of ours, and the
    // worktrees a coding agent makes (`.claude/worktrees/`) are other checkouts of this repository.
    exclude: [...configDefaults.exclude, "**/dist/**", "**/.daive/**", ".claude/worktrees/**"],
    // The server's and the plugins' suites start the real app (`TestApp`) and real processes:
    // under a full run's load, vitest's defaults cut them before their own `Effect.timeout`s,
    // which stay below these, can say what was waited for.
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // In the CI, a test that fails is run again, it alone: one that then passes is listed under
    // « Flaky Tests » in the summary of its job. On my machine it fails as it is.
    retry: process.env.CI ? 2 : 0,
  },
})
