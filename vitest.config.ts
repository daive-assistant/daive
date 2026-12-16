import { configDefaults, defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    // A project's state (`.daive/`) is a person's data, and what is built is no source of ours.
    exclude: [...configDefaults.exclude, "**/dist/**", "**/.daive/**"],
    // The server's and the plugins' suites start the real app (`TestApp`) and real processes:
    // under a full run's load, vitest's defaults cut them before their own `Effect.timeout`s,
    // which stay below these, can say what was waited for.
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
})
