import { fileURLToPath } from "node:url"
import { remoteConformance } from "@daive/sandbox/testing"
import { CONFORMANCE_CUES } from "../src/sandbox/cues.ts"
import { GitHubPlugin } from "../src/shared/plugin.ts"

/** The project of the example, whose sandbox the proof runs (on homes of its own). */
const PROJECT = fileURLToPath(new URL("../../../examples/github", import.meta.url))

remoteConformance({
  project: PROJECT,
  plugin: GitHubPlugin,
  source: { name: "synced", key: "all" },
  cues: CONFORMANCE_CUES,
})
