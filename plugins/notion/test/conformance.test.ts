import { fileURLToPath } from "node:url"
import { remoteConformance } from "@daive/sandbox/testing"
import { CONFORMANCE_CUES } from "../src/sandbox/cues.ts"
import { BOARD_FOLLOW } from "../src/sandbox/world.ts"
import { FOLLOWED, NotionPlugin } from "../src/shared/index.ts"

/** The project of the example, whose sandbox the proof runs (on homes of its own). */
const PROJECT = fileURLToPath(new URL("../../../examples/notion", import.meta.url))

remoteConformance({
  project: PROJECT,
  plugin: NotionPlugin,
  source: { name: FOLLOWED, key: BOARD_FOLLOW },
  cues: CONFORMANCE_CUES,
})
