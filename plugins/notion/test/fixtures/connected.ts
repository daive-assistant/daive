import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, saveSecret, TestApp, until } from "@daive/sandbox/testing"
import type { TargetLookup } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { FAKE_TOKEN, seededFollows } from "../../src/sandbox/world.ts"
import { NotionPlugin, PAGE_KIND } from "../../src/shared/index.ts"
import { fakeNotion } from "../fakeNotion.ts"
import { TASK } from "./writing.ts"

/** The plugin's folder, as a project lists it; also where the scripted sessions run. */
export const PLUGIN = fileURLToPath(new URL("../..", import.meta.url))

export const app = TestApp({ plugins: [PLUGIN] })

/** The real app on the fake Notion, following « Sprint board » and « Notes », once both are read. */
export const connected = (allowWrites: boolean) =>
  Effect.gen(function* () {
    const fake = yield* fakeNotion
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "notion", values: { url: fake.url, allowWrites } })
    yield* saveSecret({ owner: "notion", name: "token", value: FAKE_TOKEN })
    const notion = yield* pluginClient(NotionPlugin)
    for (const follow of seededFollows(null)) yield* notion.SaveFollow({ ...follow, id: null })
    yield* until(
      core.WatchTargets({ refs: [{ kind: PAGE_KIND, id: TASK }] }),
      ([one]: ReadonlyArray<TargetLookup>) => one?._tag === "Found",
    )
    return { fake, core, notion }
  })
