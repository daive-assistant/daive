import { ACTION_ICONS } from "@daive/sdk/ui"
import { assert, describe, it } from "@effect/vitest"
import { ICON_NAMES, LIBRARY_TYPES } from "../src/shared/library.ts"
import * as library from "../src/web/library/index.tsx"

describe("the library of the templates", () => {
  it("gives what its declarations say, and nothing more but what mounts a view", () => {
    const declared = [...LIBRARY_TYPES.matchAll(/^export declare const (\w+)/gm)].map(
      (one) => one[1] ?? "",
    )
    const { mountTemplate, ...given } = library
    assert.isFunction(mountTemplate)
    assert.sameMembers(declared, Object.keys(given))
  })

  it("names the icons of the SDK", () => {
    assert.sameMembers(
      [...ICON_NAMES],
      ACTION_ICONS.map((one) => one.name),
    )
  })
})
