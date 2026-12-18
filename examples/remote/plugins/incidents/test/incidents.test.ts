import { fileURLToPath } from "node:url"
import { remoteConformance } from "@daive/sandbox/testing"
import { cues } from "../src/sandbox/index.ts"
import { Incidents, OPEN_KEY } from "../src/shared/plugin.ts"

/** The project of the example, whose sandbox the proof runs (on homes of its own). */
const PROJECT = fileURLToPath(new URL("../../..", import.meta.url))

remoteConformance({
  project: PROJECT,
  plugin: Incidents,
  source: { name: "open", key: OPEN_KEY },
  cues,
})
