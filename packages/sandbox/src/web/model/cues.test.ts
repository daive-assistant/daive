import type { CueInfo } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { cuesByPage } from "./cues.ts"

const cue = (id: string, routes?: ReadonlyArray<string>): CueInfo => ({
  id,
  plugin: id.split("/")[0] ?? "",
  name: id.split("/")[1] ?? "",
  description: literal(id),
  takesArgs: false,
  ...(routes === undefined ? {} : { routes }),
})

describe("the cues of the page shown", () => {
  it("come first, then the others, each in the sandbox's order", () => {
    const cues = [
      cue("acme/one", ["/items"]),
      cue("acme/two"),
      cue("other/three", ["/", "/things/:id"]),
      cue("acme/four", ["/items", "/items/:id"]),
    ]
    const page = "/p/acme/items"
    const split = cuesByPage(cues, (one, route) => `/p/${one.plugin}${route}` === page)
    assert.deepStrictEqual(
      split.here.map((one) => one.id),
      ["acme/one", "acme/four"],
    )
    assert.deepStrictEqual(
      split.others.map((one) => one.id),
      ["acme/two", "other/three"],
    )
  })
})
