import { assert, describe, it } from "@effect/vitest"
import { CatalogRegistry, copyIssues } from "../../i18n/index.ts"
import { ActionsCatalogs, effectsHelpText, effectsText } from "../actions/messages.ts"
import { coreCatalogs } from "../index.ts"
import { RunMessages, runStatusText } from "../runs/messages.ts"
import { RunStatus } from "../runs/Run.ts"
import { TargetsMessages } from "../targets/messages.ts"
import { LaunchMessages } from "./messages.ts"

const catalogs = [TargetsMessages, ...ActionsCatalogs, LaunchMessages, RunMessages]

describe("the catalogs of targets, actions, launch and runs", () => {
  it("follow the copy rules", () => {
    assert.deepStrictEqual(catalogs.flatMap(copyIssues), [])
  })

  it("are the core's, each under a namespace of its own that no other core catalog takes", () => {
    const namespaces = coreCatalogs.map((catalog) => catalog.namespace)
    assert.strictEqual(new Set(namespaces).size, namespaces.length)
    for (const catalog of catalogs) {
      assert.isTrue(catalog.namespace.startsWith("core."), catalog.namespace)
      assert.include(coreCatalogs, catalog)
    }
  })

  it("have a word for every status of a run and every effect of an action", () => {
    const unknown: Array<string> = []
    const registry = new CatalogRegistry({ warn: (message) => unknown.push(message) })
    for (const catalog of coreCatalogs) registry.register(catalog)
    const words = [
      ...RunStatus.literals.map(runStatusText),
      ...(["read", "local", "external"] as const).flatMap((effects) => [
        effectsText(effects),
        effectsHelpText(effects),
      ]),
    ].map((text) => registry.render(text, "en"))
    assert.deepStrictEqual(unknown, [])
    assert.strictEqual(new Set(words).size, words.length)
  })
})
